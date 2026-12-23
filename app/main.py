import hashlib
import os
import secrets
import sqlite3
import time
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Annotated, Literal

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import workflow as flow
from .database import connect, setup
from .documents import INDEXES, LIMIT, extract, index
from .generation import Ollama, Strategy
from .retrieval import SOURCE, Search, linked

# Cookies are scoped by host, not by TCP port. Compose can run beside native.
SESSION_COOKIE = os.environ.get("RESOLVE_COOKIE", "resolveai_session")


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Login(Payload):
    user: Literal["cedar-reviewer", "cedar-agent", "harbor-reviewer", "harbor-agent"]


class DraftOptions(Payload):
    mode: Strategy = "extractive"


class Edit(Payload):
    answer: str = Field(min_length=1, max_length=4000)
    revision: int = Field(ge=1)


class Review(Payload):
    decision: Literal["approved", "rejected"]
    note: str = Field(default="", max_length=500)
    revision: int = Field(ge=1)


def token_key(request):
    return hashlib.sha256(request.cookies.get(SESSION_COOKIE, "").encode()).hexdigest()


def build(
    path=".run/resolveai.sqlite",
    semantic=True,
    generator=None,
    k=3,
    default_mode: Strategy | None = None,
):
    @asynccontextmanager
    async def lifespan(app):
        setup(path)
        app.state.search = Search(semantic)
        app.state.generator = generator
        yield

    api = FastAPI(title="ResolveAI", lifespan=lifespan, docs_url=None, redoc_url=None)
    api.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )

    @api.middleware("http")
    async def guard(request: Request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if (
                request.headers.get("x-resolveai") != "local"
                or request.headers.get("sec-fetch-site") == "cross-site"
            ):
                return JSONResponse({"detail": "Local request header required."}, 403)
            if int(request.headers.get("content-length", "0")) > LIMIT + 32000:
                return JSONResponse({"detail": "Upload limit is 1 MB."}, 413)
        if request.url.path.startswith("/api/") and set(request.query_params) - {"q"}:
            return JSONResponse({"detail": "Unexpected query parameter."}, 422)
        response = await call_next(request)
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @api.get("/health")
    def health():
        try:
            with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=0.2)) as db:
                ready = all(
                    db.execute(
                        f"""SELECT 1 FROM articles a
                        JOIN passages p ON a.id=p.article AND p.version=a.active
                        JOIN {table} k ON k.rowid=p.id JOIN tickets t ON t.workspace=a.workspace
                        JOIN users u ON u.workspace=t.workspace
                        WHERE a.workspace=? AND u.role='reviewer' LIMIT 1""",
                        (ws,),
                    ).fetchone()
                    for ws, table in INDEXES.items()
                )
        except sqlite3.Error:
            ready = False
        return JSONResponse(
            {"service": "resolveai", "status": "ok" if ready else "unavailable"},
            200 if ready else 503,
        )

    def connection():
        with closing(connect(path)) as db:
            yield db

    DB = Annotated[sqlite3.Connection, Depends(connection)]

    def identity(request: Request, db: DB):
        row = db.execute(
            """SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id
            WHERE s.token_hash=? AND s.expires>?""",
            (token_key(request), time.time()),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Select a local demo user.")
        if request.headers.get("x-demo-user", row["id"]) != row["id"]:
            raise HTTPException(409, "Session changed in another tab. Reload this page.")
        return dict(row)

    User = Annotated[dict, Depends(identity)]

    def reviewer(user: User):
        if user["role"] != "reviewer":
            raise HTTPException(403, "Reviewer access required.")
        return user

    Reviewer = Annotated[dict, Depends(reviewer)]

    def profile(user):
        search = api.state.search
        return dict(
            **user,
            retrieval=search.mode,
            model=search.encoder.name if search.encoder else "SQLite FTS5",
            dimensions=search.encoder.dim if search.encoder else None,
            generation=default_mode or (generator.name if generator else "extractive"),
            generator_model=generator.name if generator else None,
        )

    @api.post("/api/session")
    def login(payload: Login, request: Request, response: Response, db: DB):
        token = secrets.token_urlsafe(32)
        with db:
            user = flow.required(
                db.execute("SELECT * FROM users WHERE id=?", (payload.user,)).fetchone()
            )
            db.execute(
                "DELETE FROM sessions WHERE token_hash=? OR expires<=?",
                (token_key(request), time.time()),
            )
            db.execute(
                "INSERT INTO sessions VALUES(?,?,?)",
                (
                    hashlib.sha256(token.encode()).hexdigest(),
                    payload.user,
                    int(time.time()) + 28800,
                ),
            )
        response.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="strict", max_age=28800)
        return profile(user)

    @api.get("/api/session")
    def session(user: User):
        return profile(user)

    @api.get("/api/tickets")
    def inbox(db: DB, user: User):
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
    def get_ticket(tid: int, db: DB, user: User):
        return flow.ticket(db, user["workspace"], tid)

    @api.post("/api/tickets/{tid}/drafts")
    def draft(tid: int, db: DB, user: User, options: DraftOptions | None = None):
        strategy = options.mode if options else default_mode
        return flow.create_draft(db, user, tid, api.state.search, generator, k, strategy)

    @api.get("/api/drafts/{did}")
    def get_draft(did: int, db: DB, user: User):
        return flow.get_draft(db, user["workspace"], did)

    @api.patch("/api/drafts/{did}")
    def edit(did: int, payload: Edit, db: DB, user: User):
        return flow.change(db, user, did, **payload.model_dump())

    @api.post("/api/drafts/{did}/reviews")
    def decide(did: int, payload: Review, db: DB, user: Reviewer):
        return flow.change(db, user, did, **payload.model_dump())

    @api.get("/api/search")
    def search(q: Annotated[str, Query(min_length=1, max_length=1000)], db: DB, user: User):
        mode, rows = api.state.search.find(db, user["workspace"], q)
        return {"mode": mode, "results": rows}

    @api.get("/api/passages/{pid}")
    def passage(pid: int, db: DB, user: User):
        return linked(
            flow.required(
                db.execute(
                    SOURCE + " WHERE a.workspace=? AND p.id=?", (user["workspace"], pid)
                ).fetchone()
            )
        )

    @api.get("/api/articles/{article}")
    def article(article: str, db: DB, user: User):
        rows = [
            linked(r)
            for r in db.execute(
                SOURCE + " WHERE a.workspace=? AND a.id=? AND p.version=a.active ORDER BY p.id",
                (user["workspace"], article),
            )
        ]
        if not rows:
            raise HTTPException(404, "Article not found.")
        return rows

    @api.post("/api/articles")
    def upload(
        db: DB,
        user: Reviewer,
        slug: Annotated[str, Form(pattern="^[a-z0-9]{1,48}$")],
        title: Annotated[str, Form(min_length=1, max_length=100)],
        file: Annotated[UploadFile, File()],
    ):
        try:
            pages = extract(file.filename or "", file.file.read(LIMIT + 1))
            with db:
                db.execute("BEGIN IMMEDIATE")
                return index(db, user["workspace"], slug, title, pages)
        except ValueError as e:
            raise HTTPException(422, str(e)) from None

    ui = Path("web/dist")

    @api.get("/docs", response_class=HTMLResponse, include_in_schema=False)
    def docs():
        if not (ui / "swagger-ui-bundle.js").is_file():
            return '<h1>ResolveAI</h1><a href="/openapi.json">OpenAPI schema</a><p>Build the UI for interactive docs.</p>'
        return """<!doctype html><html lang="en"><head><title>ResolveAI API</title>
        <link rel="stylesheet" href="/swagger-ui.css"><link rel="icon" href="data:,"></head>
        <body><div id="swagger-ui"></div><script src="/swagger-ui-bundle.js"></script>
        <script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#swagger-ui',validatorUrl:null,
            requestInterceptor: r => { r.headers['X-ResolveAI']='local'; return r; }
        })</script></body></html>"""

    if ui.joinpath("index.html").exists():
        api.mount("/", StaticFiles(directory=ui, html=True), name="ui")
    else:

        @api.get("/", response_class=HTMLResponse)
        def fallback():
            return 'ResolveAI API ready. Build the UI and restart. <a href="/docs">API docs</a>'

    return api


model = os.getenv("OLLAMA_MODEL")
app = build(
    os.getenv("RESOLVE_DB", ".run/resolveai.sqlite"),
    os.getenv("RETRIEVAL") != "keyword",
    Ollama(model, os.getenv("OLLAMA_PORT", "11434")) if model else None,
    default_mode="extractive",
)
