"""Storage boundaries independent of a hosted Redis account."""

import time
from contextlib import closing

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import public, snapshots
from app.database import connect


def test_authentication():
    with closing(connect(":memory:")) as db:
        db.execute("CREATE TABLE sample(i)")
        blob = snapshots.encode("sample", db)
        assert snapshots.decode("sample", blob) == db.serialize()
        for key, value in (("other", blob), ("sample", blob[:-1])):
            with pytest.raises(HTTPException) as exc:
                snapshots.decode(key, value)
            assert exc.value.status_code == 503


class Storage:
    def __init__(self):
        self.data = {}
        self.fail = False

    def delete(self, *keys):
        for key in keys:
            self.data.pop(key, None)

    def close(self):
        pass

    def get(self, key):
        return self.data.get(key)

    def exists(self, key):
        return key in self.data

    def eval(self, script, n, key, leases, old, now, expiry, capacity, blob):
        if self.fail:
            raise ConnectionError("Unavailable")
        if self.data.get(key, b"")[:32] != old:
            return 0
        if not old and ":probe:" not in key and len(self.data) >= capacity:
            return -1
        self.data[key] = blob
        return 1


@pytest.mark.semantic
def test_require_tls():
    assert snapshots.configure(None, 2) is None
    for url in [
        "",
        "redis://localhost",
        "rediss://example.test",
        "rediss://:x@example.test?ssl_cert_reqs=none",
    ]:
        with pytest.raises(RuntimeError):
            snapshots.configure(url, 2)


@pytest.mark.semantic
def test_stateless_replacement_and_conflicts(tmp_path, monkeypatch):
    client = Storage()
    store = snapshots.Snapshots(client, 1)
    headers = {"X-ResolveAI": "local"}

    def serve(name):
        return TestClient(
            public.build(tmp_path / name, store=store),
            base_url="https://testserver",
            headers=headers,
        )

    with serve("old") as c:
        assert c.post("/api/guest", json={}).status_code == 200
        token = c.cookies[public.COOKIE]
        assert c.post("/api/guest", json={}).status_code == 409
        assert c.get("/api/session").json()["persistent"]
        d = c.post(
            "/api/questions", json={"question": "How long can I return my unused jacket?"}
        ).json()
        path = f"/api/drafts/{d['id']}"
        assert "14 days" in d["answer"]
        client.fail = True
        vote = {"revision": 1, "decision": "approved"}
        assert c.post(path + "/reviews", json=vote).status_code == 503
        client.fail = False
        assert c.get(path).json()["status"] == "pending"
        with pytest.raises(HTTPException) as exc, store.database(token, None, False) as stale:
            assert c.post(path + "/reviews", json=vote).status_code == 200
            with stale:
                stale.execute("UPDATE guest_state SET last_ticket=1048")
        assert exc.value.status_code == 409

    with serve("new") as c:
        assert c.post("/api/guest", json={}).status_code == 503
        c.cookies.set(public.COOKIE, token)
        assert c.get(path).json()["status"] == "approved"
        assert c.post(path + "/reviews", json=vote).status_code == 409
        assert not list(tmp_path.rglob("guest-*.sqlite"))
        monkeypatch.setattr(time, "time", lambda: int(token[:10]) + 1)
        assert c.get(path).status_code == 401
