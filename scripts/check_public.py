"""Exercise an isolated public image, its persistent volume and a fresh filesystem."""

import json
import os
import secrets
import subprocess
import time

import httpx


def docker(*args):
    return subprocess.check_output(
        ["docker", *args], text=True, stderr=subprocess.STDOUT if args[0] == "logs" else None
    ).strip()


IMAGE = os.getenv("RESOLVE_IMAGE", "resolveai-public:local")
PLATFORM = "linux/" + docker("image", "inspect", IMAGE, "--format", "{{.Architecture}}")
CPUS = os.getenv("CHECK_CPUS", "1")
APPROVE = {"revision": 1, "decision": "approved"}
Q = "How many days after delivery may I send my untouched purchase back?"
HEADERS = {"X-ResolveAI": "local"}


def start(volume, port):
    before = time.monotonic()
    cid = docker(
        "run",
        "--rm",
        "-d",
        "--platform",
        PLATFORM,
        "--cpus",
        CPUS,
        "--memory",
        "384m",
        "--memory-swap",
        "384m",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--read-only",
        "--tmpfs",
        "/tmp:size=16m,noexec,nosuid",
        *(
            ["-v", f"{volume}:/data"]
            if volume
            else ["--tmpfs", "/data:uid=10001,gid=10001,size=16m"]
        ),
        "-e",
        f"PORT={port}",
        "-p",
        f"127.0.0.1::{port}",
        IMAGE,
    )
    try:
        url = "http://" + docker("port", cid, f"{port}/tcp")
        with httpx.Client(base_url=url, timeout=20, trust_env=False) as c:
            while time.monotonic() - before < 140:
                try:
                    r = c.get("/health")
                    if r.status_code == 200:
                        assert r.json() == {"service": "resolveai", "status": "ok"}
                        assert len(r.headers["x-request-id"]) == 16
                        print(
                            "Ready seconds",
                            round(time.monotonic() - before, 3),
                            "port",
                            port,
                            flush=True,
                        )
                        return cid, url
                except httpx.HTTPError:
                    pass
                time.sleep(0.2)
        raise RuntimeError("Health timeout")
    except BaseException:
        docker("stop", cid)
        raise


def guest(c):
    r = c.post("/api/guest", json={}).raise_for_status()
    assert "Secure" in r.headers["set-cookie"]
    # Only within the test's loopback connection. The browser test uses the real cookie jar.
    c.headers["Cookie"] = r.headers["set-cookie"].split(";")[0]


def verify_row(cid, did):
    proof = docker(
        "exec",
        cid,
        ".venv/bin/python",
        "-c",
        '''import glob,sqlite3,sys,json
rows=[]
for f in glob.glob("/data/guest-*.sqlite"):
 with sqlite3.connect(f) as db:
  rows.extend(db.execute("""SELECT r.draft, r.decision, p.article, p.version
    FROM reviews r JOIN citations c ON c.draft=r.draft
    JOIN passages p ON c.passage=p.id WHERE r.draft=? AND c.cited=1""",(int(sys.argv[1]),)))
print(json.dumps(rows))''',
        str(did),
    )
    assert json.loads(proof) == [[did, "approved", "cedar-returns", 1]]
    print("SQLite review", proof, flush=True)


def peak(cid):
    mib = round(int(docker("exec", cid, "cat", "/sys/fs/cgroup/memory.peak")) / 2**20, 2)
    print("Peak MiB", mib, flush=True)


def run():
    print(
        "Platform",
        PLATFORM,
        "CPU",
        CPUS,
        "image",
        docker("image", "inspect", IMAGE, "--format", "{{.Id}}"),
    )
    volume = docker("volume", "create", "resolveai-check-" + secrets.token_hex(6))
    cid = None
    try:
        cid, url = start(volume, 8012)
        assert docker("exec", cid, "id", "-u") != "0"
        with httpx.Client(base_url=url, headers=HEADERS, timeout=30, trust_env=False) as c:
            guest(c)
            session = c.get("/api/session").raise_for_status().json()
            assert session["retrieval"] == "semantic" and session["dimensions"] == 384
            t = time.monotonic()
            reply = c.post("/api/questions", json={"question": Q}).raise_for_status().json()
            print("First question seconds", round(time.monotonic() - t, 3))
            assert "14 days" in reply["answer"] and reply["retrieval"] == "semantic"
            source = reply["sources"][0]
            assert source["article"] == "cedar-returns" and source["cited"]
            assert c.get(source["url"]).json()["body"] == reply["answer"]
            did = reply["id"]
            target = f"/api/drafts/{did}"
            assert c.post(target + "/reviews", json=APPROVE).json()["status"] == "approved"
            assert c.post(target + "/reviews", json=APPROVE).status_code == 409
            cookie = c.headers["Cookie"]
            verify_row(cid, did)
            c.post("/api/session", json={"workspace": "harbor"}).raise_for_status()
            assert c.get(target).status_code == 404
            harbor = c.post("/api/questions", json={"question": Q}).raise_for_status().json()
            assert (
                "30 days" in harbor["answer"]
                and harbor["sources"][0]["article"] == "harbor-returns"
            )
            assert (
                c.post("/api/questions", json={"question": "Is there a student discount?"}).json()[
                    "status"
                ]
                == "abstained"
            )
            c.post("/api/session", json={"workspace": "cedar"}).raise_for_status()
            print("PASS 14/30, exact citation, unsupported request, duplicate and workspace checks")
        with httpx.Client(base_url=url, headers=HEADERS, timeout=30, trust_env=False) as c:
            guest(c)
            assert c.get(target).status_code == 404
            assert c.post(target + "/reviews", json=APPROVE).status_code == 404
        peak(cid)
        subprocess.run(["node", "web/public.mjs", url + "/"], check=True)
        peak(cid)
        logs = docker("logs", cid)
        assert (
            Q not in logs
            and cookie not in logs
            and "request_id=" in logs
            and "duration_ms=" in logs
        )
        docker("stop", cid)
        cid = None
        cid, url = start(volume, 18012)
        with httpx.Client(
            base_url=url, headers={**HEADERS, "Cookie": cookie}, trust_env=False
        ) as c:
            assert c.get(target).raise_for_status().json()["status"] == "approved"
            verify_row(cid, did)
            print("PASS recreation with same volume and changed PORT")
        docker("stop", cid)
        cid = None
        cid, url = start(None, 8012)
        with httpx.Client(
            base_url=url, headers={**HEADERS, "Cookie": cookie}, trust_env=False
        ) as c:
            assert c.get(target).status_code == 401
            guest(c)
            assert c.get(target).status_code == 404
            print("PASS empty storage resets guest state")
    finally:
        if cid:
            docker("stop", cid)
        docker("volume", "rm", volume)


if __name__ == "__main__":
    run()
