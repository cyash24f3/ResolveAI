"""One SQLite database per expiring guest. No local admin endpoints."""

import asyncio
import hashlib
import logging
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import asynccontextmanager, closing, contextmanager, suppress
from pathlib import Path
from typing import Annotated, Literal

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from . import snapshots, workflow
from .database import connect, setup
from .documents import INDEXES
from .retrieval import SOURCE, Search, linked

COOKIE = "__Host-resolveai"
TTL = 3600
CAPACITY = 256
MAX_BODY = 4096
logger = logging.getLogger("uvicorn.error")


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Workspace(Payload):
    workspace: Literal["cedar", "harbor"]


class Question(Payload):
    question: str = Field(min_length=3, max_length=500)


class Options(Payload):
    mode: Literal["extractive"] = "extractive"


class Decision(Payload):
    revision: int = Field(ge=1)
    decision: Literal["approved", "rejected"]
    note: Literal[""] = ""


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Guests:
    def __init__(self, root, store=None):
        self.store = store
        self.root = root
        self.lock = threading.Lock()
        self.active = set()

    def sweep(self):
        with self.lock:
            now = time.time()
            for path in self.root.glob("guest-*.sqlite"):
                match = re.fullmatch(r"guest-([0-9]{10})-[a-f0-9]{64}\.sqlite", path.name)
                if match and path not in self.active and int(match[1]) <= now:
                    path.unlink(missing_ok=True)
                    Path(str(path) + "-journal").unlink(missing_ok=True)

    def locate(self, request):
        token = request.cookies.get(COOKIE, "")
        if not re.fullmatch("[0-9]{10}-[0-9a-f]{64}", token):
            return None
        return self.root / f"guest-{token[:10]}-{digest(token)}.sqlite"

    def create(self, response):
        expires = int(time.time()) + TTL
        token = f"{expires}-{secrets.token_hex(32)}"
        key = digest(token)
        path = self.root / f"guest-{expires}-{key}.sqlite"
        with self.database(path, token, create=True) as db, db:
            db.execute("UPDATE users SET name='Guest reviewer' WHERE role='reviewer'")
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (key, "cedar-reviewer", expires))
            db.execute("CREATE TABLE guest_state (last_ticket INTEGER, next_draft INTEGER)")
            db.execute(
                "INSERT INTO guest_state VALUES (?,?)", (1048, secrets.randbelow(2**50) + 2**50)
            )
        response.set_cookie(
            COOKIE, token, secure=True, httponly=True, samesite="strict", max_age=TTL, path="/"
        )

    def exists(self, path, token):
        if not path or int(token[:10]) <= time.time():
            return False
        return self.store.exists(digest(token)) if self.store else path.is_file()

    @contextmanager
    def database(self, path, token, *, create=False):
        if self.store:
            with self.store.database(token, self.root / "policies.sqlite", create) as db:
                yield db
            return
        with self.lock:
            if create:
                if sum(1 for _ in self.root.glob("guest-*.sqlite")) >= CAPACITY:
                    raise HTTPException(503, "Guest capacity reached. Try again later.")
                setup(path)
            elif not path.is_file():
                raise HTTPException(401, "Guest session expired. Reload to start again.")
            if path in self.active:
                raise HTTPException(409, "Guest busy. Retry the request.")
            self.active.add(path)
        try:
            with closing(connect(path)) as db:
                yield db
        finally:
            with self.lock:
                self.active.discard(path)

    def open(self, request: Request):
        path = self.locate(request)
        if not path or int(request.cookies[COOKIE][:10]) <= time.time():
            raise HTTPException(401, "Guest session expired. Reload to start again.")
        with self.database(path, request.cookies[COOKIE]) as db:
            record = db.execute(
                """SELECT u.*,s.expires FROM sessions s JOIN users u ON s.user_id=u.id
            WHERE token_hash=? AND expires>?""",
                (digest(request.cookies[COOKIE]), time.time()),
            ).fetchone()
            if not record:
                raise HTTPException(401, "Guest session expired. Reload to start again.")
            user = dict(record)
            if request.headers.get("x-demo-user", user["id"]) != user["id"]:
                raise HTTPException(409, "Workspace changed. Reload the inbox.")
            yield db, user


def build(root, ui=Path("web/dist"), *, store=None):
    guests = Guests(Path(root), store)
    probe = guests.root / "policies.sqlite"

    async def cleanup():
        while True:
            await asyncio.sleep(60)
            await asyncio.to_thread(guests.sweep)

    @asynccontextmanager
    async def lifespan(api):
        if store:
            try:
                await asyncio.to_thread(store.check)
            except Exception:  # noqa: BLE001 - never emit provider errors or credentials
                raise RuntimeError("Guest storage verification failed") from None
        setup(probe)
        guests.sweep()
        search = Search(strict=True)
        if search.mode != "semantic" or search.encoder.dim != 384:
            raise RuntimeError("Verified MiniLM weights required")
        with closing(connect(probe)) as db:
            for ws in INDEXES:
                search.find(db, ws, "return an unused item")
        api.state.search = search
        task = asyncio.create_task(cleanup())
        try:
            yield
        finally:
            if store:
                store.client.close()
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    api = FastAPI(lifespan=lifespan, openapi_url=None, docs_url=None, redoc_url=None)

    @api.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        return JSONResponse({"detail": "Invalid request."}, 422)

    @api.middleware("http")
    async def guard(request: Request, call_next):
        rid = secrets.token_hex(8)
        start = time.monotonic()
        try:
            async with asyncio.timeout(20):
                response = await checked(request, call_next)
        except TimeoutError:
            response = JSONResponse({"detail": "Request timed out."}, 504)
        except Exception:  # noqa: BLE001 - keep errors and guest data out of public logs
            response = JSONResponse({"detail": "Service unavailable."}, 503)
        response.headers.update(
            {
                "X-Request-ID": rid,
                "Cache-Control": "no-store",
                "X-Frame-Options": "DENY",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
            }
        )
        logger.info(
            "request_id=%s status=%d duration_ms=%.1f",
            rid,
            response.status_code,
            1000 * (time.monotonic() - start),
        )
        return response

    async def checked(request, call_next):
        headers = request.headers
        if request.url.query or request.method not in {"GET", "HEAD", "POST"}:
            return JSONResponse({"detail": "Unsupported request."}, 405)
        if request.method == "POST":
            origin = headers.get("origin")
            host = headers.get("host", "")
            if (
                headers.get("x-resolveai") != "local"
                or headers.get("sec-fetch-site", "same-origin") not in {"same-origin", "none"}
                or (
                    origin
                    and origin != "https://" + host
                    and not (
                        origin == "http://" + host
                        and host.split(":")[0] in {"127.0.0.1", "localhost"}
                    )
                )
            ):
                return JSONResponse({"detail": "Same-origin request required."}, 403)
            if headers.get("content-type", "").split(";")[0] != "application/json":
                return JSONResponse({"detail": "JSON required."}, 415)
            length = headers.get("content-length", "")
            if (
                not length.isdigit()
                or len(length) > 5
                or int(length) > MAX_BODY
                or "transfer-encoding" in headers
            ):
                return JSONResponse({"detail": "Request too large or missing length."}, 413)
            if len(await request.body()) != int(length):
                return JSONResponse({"detail": "Invalid length."}, 400)
        return await call_next(request)

    @api.get("/health")
    def health():
        ok = False
        try:
            with closing(sqlite3.connect(f"file:{probe}?mode=rw", uri=True, timeout=0.3)) as db:
                db.execute("BEGIN IMMEDIATE")
                ok = api.state.search.mode == "semantic" and all(
                    db.execute(
                        f"SELECT 1 FROM {table} WHERE {table} MATCH 'return' LIMIT 1"
                    ).fetchone()
                    for table in INDEXES.values()
                )
                db.rollback()
        except sqlite3.Error:
            pass
        return JSONResponse(
            {"service": "resolveai", "status": "ok" if ok else "unavailable"}, 200 if ok else 503
        )

    Guest = Annotated[tuple, Depends(guests.open, scope="function")]

    def profile(db, user):
        enc = api.state.search.encoder
        return {
            **user,
            "public": True,
            "persistent": store is not None,
            "retrieval": "semantic",
            "model": enc.name,
            "dimensions": enc.dim,
            "generation": "extractive",
            "generator_model": None,
            "last_ticket": db.execute("SELECT last_ticket FROM guest_state").fetchone()[0],
        }

    @api.post("/api/guest")
    def issue(payload: Payload, request: Request, response: Response):
        path = guests.locate(request)
        if guests.exists(path, request.cookies.get(COOKIE, "")):
            raise HTTPException(409, "Use the current guest.")
        guests.create(response)
        return {"created": True}

    @api.get("/api/session")
    def session(guest: Guest):
        return profile(*guest)

    @api.post("/api/session")
    def switch(payload: Workspace, guest: Guest):
        db, _ = guest
        with db:
            user = workflow.required(
                db.execute(
                    "SELECT * FROM users WHERE role='reviewer' AND workspace=?",
                    (payload.workspace,),
                ).fetchone()
            )
            db.execute("UPDATE sessions SET user_id=?", (user["id"],))
            db.execute(
                "UPDATE guest_state SET last_ticket=(SELECT max(id) FROM tickets WHERE workspace=?)",
                (payload.workspace,),
            )
        return profile(db, user)

    @api.get("/api/tickets")
    def inbox(guest: Guest):
        db, user = guest
        return [
            dict(r)
            for r in db.execute(
                """SELECT t.*,
            (SELECT status FROM drafts WHERE ticket=t.id ORDER BY id DESC LIMIT 1) status,
            (SELECT body FROM messages WHERE ticket=t.id ORDER BY id LIMIT 1) preview
            FROM tickets t WHERE workspace=? ORDER BY t.id DESC""",
                (user["workspace"],),
            )
        ]

    @api.get("/api/tickets/{tid}")
    def ticket(tid: int, guest: Guest):
        db, user = guest
        return workflow.ticket(db, user["workspace"], tid)

    def generate(db, user, tid):
        if db.execute("SELECT count(*) FROM drafts").fetchone()[0] >= 80:
            raise HTTPException(429, "Guest limit reached.")
        return workflow.create_draft(
            db, user, tid, api.state.search, None, strategy="extractive", public=True
        )

    @api.post("/api/questions")
    def ask(payload: Question, guest: Guest):
        db, user = guest
        if (
            db.execute("SELECT count(*) FROM tickets").fetchone()[0] >= 48
            or db.execute("SELECT count(*) FROM drafts").fetchone()[0] >= 80
        ):
            raise HTTPException(429, "Guest question limit reached.")
        with db:
            tid = db.execute(
                """INSERT INTO tickets(workspace,subject,customer,email,received)
                VALUES(?,'Policy question','Demo customer','guest@example.test','Now')""",
                (user["workspace"],),
            ).lastrowid
            db.execute(
                "INSERT INTO messages(ticket,body,sent) VALUES(?,?,'Now')", (tid, payload.question)
            )
        return generate(db, user, tid)

    @api.post("/api/tickets/{tid}/drafts")
    def draft(tid: int, payload: Options, guest: Guest):
        return generate(*guest, tid)

    @api.get("/api/drafts/{did}")
    def get(did: int, guest: Guest):
        db, user = guest
        return workflow.get_draft(db, user["workspace"], did)

    @api.post("/api/drafts/{did}/reviews")
    def decide(did: int, payload: Decision, guest: Guest):
        db, user = guest
        if user["role"] != "reviewer":
            raise HTTPException(403, "Reviewer required.")
        return workflow.change(db, user, did, public=True, **payload.model_dump())

    @api.get("/api/passages/{pid}")
    def source(pid: int, guest: Guest):
        db, user = guest
        return linked(
            workflow.required(
                db.execute(
                    SOURCE + " WHERE a.workspace=? AND p.id=?", (user["workspace"], pid)
                ).fetchone()
            )
        )

    if (ui / "index.html").is_file():
        api.mount("/", StaticFiles(directory=ui, html=True))
    return api


if __name__ == "__main__":
    uvicorn.run(
        build(
            os.environ.get("RESOLVE_DATA", "/data"),
            store=snapshots.configure(os.environ.get("RESOLVE_REDIS_URL"), CAPACITY),
        ),
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8012")),
        workers=1,
        access_log=False,
        limit_concurrency=24,
        timeout_keep_alive=5,
        timeout_graceful_shutdown=20,
        proxy_headers=False,
        server_header=False,
    )
