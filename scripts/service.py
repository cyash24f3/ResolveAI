"""Manage just the native server whose PID and absolute app directory we recorded."""

import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
run = ROOT / ".run"
run.mkdir(exist_ok=True)
state = run / "service.json"


def ours(pid):
    result = subprocess.run(
        ["ps", "-ww", "-p", str(pid), "-o", "command="], check=False, capture_output=True, text=True
    )
    return f"-m uvicorn app.main:app --app-dir {ROOT} " in result.stdout


def stop(pid):
    if not ours(pid):
        return
    os.kill(pid, signal.SIGTERM)
    for _ in range(100):
        if not ours(pid):
            return
        time.sleep(0.1)
    raise SystemExit("Server is still shutting down. See .run/server.log.")


def start():
    port = int(os.getenv("PORT", "8012"))
    host = "127.0.0.1"
    url = f"http://{host}:{port}"
    with socket.socket() as sock:
        if sock.connect_ex((host, port)) == 0:
            raise SystemExit(f"{url} is occupied. Set PORT to a free port and retry.")
    with (run / "server.log").open("ab") as log:
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--app-dir",
                str(ROOT),
                "--host",
                host,
                "--port",
                str(port),
                "--no-access-log",
            ],
            stdout=log,
            stderr=log,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )
    state.write_text(json.dumps({"pid": proc.pid, "url": url}))
    for _ in range(150):
        if proc.poll() is not None:
            break
        try:
            with urllib.request.urlopen(url + "/health", timeout=0.5) as r:
                if json.load(r) == {"service": "resolveai", "status": "ok"}:
                    print(f"ResolveAI ready at {url}")
                    return
        except OSError:
            time.sleep(0.1)
    stop(proc.pid)
    raise SystemExit("Startup failed. Check .run/server.log.")


if __name__ == "__main__":
    action = sys.argv[1]
    current = json.loads(state.read_text()) if state.exists() else {}
    if action == "stop":
        if current:
            stop(current["pid"])
            state.unlink()
        print("ResolveAI stopped.")
    elif action == "start":
        if current and ours(current["pid"]):
            print("Already running at", current["url"])
        else:
            start()
