"""Replace disposable apps with empty /data against an isolated TLS Redis container."""

import secrets
import subprocess
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

import httpx
from check_public import APPROVE, HEADERS, IMAGE, PLATFORM, Q, docker, guest, peak

REDIS = (
    "redis:8.10.3-alpine@sha256:7958cfbb9d152f87dadfbc89f1b0b15938f0b81ff8982feb327476f4911935c3"
)


def wait(url, cid):
    for attempt in range(360):
        if attempt % 10 == 0 and docker("inspect", "-f", "{{.State.Running}}", cid) != "true":
            raise RuntimeError("Storage test app exited during startup")
        try:
            if httpx.get(url + "/health", timeout=2, trust_env=False).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.3)
    raise RuntimeError("Storage test startup failed")


def remove(container):
    subprocess.run(["docker", "rm", "-fv", container], capture_output=True, check=False)


def run(root):
    with ExitStack() as stack:
        network = "resolveai-store-" + secrets.token_hex(5)
        docker("network", "create", network)
        stack.callback(docker, "network", "rm", network)
        password = secrets.token_hex(24)
        tls = root / "tls"
        tls.mkdir()
        tls.chmod(0o755)
        cert = tls / "cert.pem"
        key = tls / "key.pem"
        subprocess.run(
            [
                "openssl",
                "req",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-x509",
                "-days",
                "1",
                "-subj",
                "/CN=store",
                "-addext",
                "subjectAltName=DNS:store",
                "-keyout",
                str(key),
                "-out",
                str(cert),
            ],
            check=True,
            capture_output=True,
        )
        # Host directory stays private. Only the disposable Redis container mounts it.
        key.chmod(0o644)
        (tls / "redis.conf").write_text(f"requirepass {password}\n")
        (tls / "redis.conf").chmod(0o644)
        redis = docker(
            "run",
            "-d",
            "--network",
            network,
            "--network-alias",
            "store",
            "-v",
            f"{tls}:/cert:ro",
            REDIS,
            "redis-server",
            "/cert/redis.conf",
            "--port",
            "0",
            "--tls-port",
            "6379",
            "--tls-auth-clients",
            "no",
            "--tls-cert-file",
            "/cert/cert.pem",
            "--tls-key-file",
            "/cert/key.pem",
            "--tls-ca-cert-file",
            "/cert/cert.pem",
            "--appendonly",
            "yes",
            "--appendfsync",
            "always",
        )
        stack.callback(remove, redis)
        config = root / "app.env"
        config.write_text(f"RESOLVE_REDIS_URL=rediss://default:{password}@store:6379\n")
        config.chmod(0o600)

        def start():
            cid = docker(
                "run",
                "-d",
                "--platform",
                PLATFORM,
                "--network",
                network,
                "--read-only",
                "--tmpfs",
                "/data:uid=10001,gid=10001,size=16m",
                "--tmpfs",
                "/tmp:size=16m",
                "--memory",
                "384m",
                "--memory-swap",
                "384m",
                "--cap-drop",
                "ALL",
                "--env-file",
                str(config),
                "-e",
                "SSL_CERT_FILE=/tmp-cert.pem",
                "-v",
                f"{cert}:/tmp-cert.pem:ro",
                "-p",
                "127.0.0.1::8012",
                IMAGE,
            )
            stack.callback(remove, cid)
            url = "http://" + docker("port", cid, "8012/tcp")
            wait(url, cid)
            return cid, url

        cid, url = start()
        with httpx.Client(base_url=url, headers=HEADERS, trust_env=False, timeout=20) as c:
            guest(c)
            assert c.get("/api/session").json()["persistent"]
            reply = c.post("/api/questions", json={"question": Q}).raise_for_status().json()
            path = f"/api/drafts/{reply['id']}"
            assert "14 days" in reply["answer"]
            assert (
                c.post(path + "/reviews", json=APPROVE).raise_for_status().json()["status"]
                == "approved"
            )
            ticket = f"/api/tickets/{reply['ticket']}"
            history = c.get(ticket).json()["history"]
            assert history[0]["reviewed"] and history[0]["status"] == "approved"
            print("Approved draft", reply["id"], history[0]["reviewed"], flush=True)
            assert "guest-" not in docker("exec", cid, "ls", "/data")
            docker("restart", cid)
            url = "http://" + docker("port", cid, "8012/tcp")
            wait(url, cid)
            assert c.get(url + ticket).json()["history"] == history
            print("PASS process restart with temporary storage", flush=True)
            remove(cid)
            docker("restart", redis)
            cid, url = start()
            assert c.get(url + ticket).json()["history"] == history
            assert c.post(url + path + "/reviews", json=APPROVE).status_code == 409
            print(
                "PASS replacement, empty /data, Redis restart, complete history and duplicate decision",
                flush=True,
            )
            docker("stop", redis)
            assert c.post(url + "/api/questions", json={"question": Q}).status_code == 503
            assert c.get(url + ticket).status_code == 503
            docker("start", redis)
            time.sleep(1)
            assert c.get(url + ticket).json()["history"] == history
            print("PASS store outage and recovery", flush=True)
            assert password not in docker("logs", cid)
        with httpx.Client(base_url=url, headers=HEADERS, trust_env=False) as other:
            guest(other)
            assert other.get(path).status_code == 404
            assert other.post(path + "/reviews", json=APPROVE).status_code == 404
        subprocess.run(["node", "web/public.mjs", url + "/"], check=True)
        peak(cid)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="resolveai-test-") as directory:
        run(Path(directory))
