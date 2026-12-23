"""Run Playwright on an isolated loopback port and throwaway seeded SQLite file."""

import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

with tempfile.TemporaryDirectory() as folder, socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    sock.listen()
    port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = {
        **os.environ,
        "RESOLVE_DB": folder + "/ui.sqlite",
        "OLLAMA_MODEL": os.getenv("BROWSER_MODEL", ""),
    }
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--fd",
            str(sock.fileno()),
            "--no-access-log",
        ],
        env=env,
        pass_fds=(sock.fileno(),),
    )
    try:
        sock.close()
        for _ in range(70):
            try:
                urllib.request.urlopen(url + "/health", timeout=0.5).close()
                break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Test instance did not start")
        subprocess.run(["node", "web/browser.mjs", url], check=True)
    finally:
        server.terminate()
        server.wait(timeout=10)
