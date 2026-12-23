"""Test the Compose image using a fresh temporary DB, leaving the regular service alone."""

import os
import subprocess
import time

import httpx


def docker(*args):
    return subprocess.run(
        ["docker", *args], check=True, capture_output=True, text=True
    ).stdout.strip()


def check(container):
    address = docker("port", container, "8012/tcp")
    assert address.startswith("127.0.0.1:")
    url = "http://" + address
    for _ in range(45):
        status = docker("inspect", "--format", "{{.State.Health.Status}}", container)
        if status == "healthy":
            break
        time.sleep(1)
    assert status == "healthy", status
    print("Container", url, "health", status, flush=True)
    counts = docker(
        "exec",
        container,
        ".venv/bin/python",
        "-c",
        """import sqlite3,os
db=sqlite3.connect(os.environ['RESOLVE_DB'])
print([db.execute('select count(*) from '+t).fetchone()[0] for t in
       ('workspaces','users','tickets','messages','articles','versions','passages','drafts')])""",
    )
    assert counts == "[2, 4, 16, 18, 16, 16, 16, 0]", counts
    print("Fresh seed counts", counts)
    with httpx.Client(base_url=url, headers={"X-ResolveAI": "local"}, trust_env=False) as c:
        for endpoint in ("/", "/docs", "/openapi.json", "/health"):
            response = c.get(endpoint).raise_for_status()
            print(endpoint, response.status_code)
        assert response.json() == {"service": "resolveai", "status": "ok"}
        assert c.get("/api/tickets").status_code == 401
        for workspace, days in [("cedar", 14), ("harbor", 30)]:
            profile = (
                c.post("/api/session", json={"user": workspace + "-reviewer"})
                .raise_for_status()
                .json()
            )
            assert profile["retrieval"] == "semantic" and profile["dimensions"] == 384, profile
            result = (
                c.get("/api/search", params={"q": "What is your return window?"})
                .raise_for_status()
                .json()
            )
            assert result["mode"] == "semantic"
            first = result["results"][0]
            assert first["article"] == workspace + "-returns" and f"{days} days" in first["body"]
            assert c.get(first["url"]).json()["body"] == first["body"]
            print(
                profile["model"],
                profile["dimensions"],
                first["article"],
                days,
                "days",
                round(first["score"], 4),
            )
    print("Running Chromium against the container", flush=True)
    subprocess.run(["node", "web/browser.mjs", url], check=True)
    reviews = docker(
        "exec",
        container,
        ".venv/bin/python",
        "-c",
        "import sqlite3,os; print(sqlite3.connect(os.environ['RESOLVE_DB']).execute('select decision from reviews order by id').fetchall())",
    )
    assert reviews == "[('approved',), ('rejected',)]", reviews
    print("Container review rows", reviews)
    # Only this throwaway container's /tmp database is moved. Never touch the named volume.
    demo_path = "/tmp/resolveai-check.sqlite"
    docker("exec", container, "mv", demo_path, demo_path + ".offline")
    try:
        r = httpx.get(url + "/health", trust_env=False)
        assert r.status_code == 503 and r.json() == {
            "service": "resolveai",
            "status": "unavailable",
        }
        print("Isolated DB outage", r.status_code, r.json())
    finally:
        docker("exec", container, "mv", demo_path + ".offline", demo_path)
    assert httpx.get(url + "/health", trust_env=False).status_code == 200
    print("Recovered HTTP 200")


if __name__ == "__main__":
    os.environ.setdefault("SCREENSHOTS", ".run/container-screens")
    cid = docker(
        "compose",
        "run",
        "--rm",
        "--detach",
        "--no-deps",
        "--publish",
        "127.0.0.1::8012",
        "-e",
        "RESOLVE_DB=/tmp/resolveai-check.sqlite",
        "inbox",
    )
    try:
        check(cid)
    finally:
        docker("stop", cid)
