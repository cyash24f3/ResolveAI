# Server-side Docker release

Use **Dockerfile.public** at repository root for the isolated guest service. The original Dockerfile and compose.yaml run the local role simulator. Only the public entry point is suitable for the Internet. The [separate Pages edition](https://cyash24f3.github.io/ResolveAI/) performs inference in the browser and does not exercise this service.

## Build and run

Use Docker with BuildKit, Linux containers, Compose v2 and a free loopback port. Build on the target architecture. No build arguments, API credentials or model mounts are needed.

```sh
docker compose -f compose.public.yaml up --build -d
docker compose -f compose.public.yaml ps
curl -fsS http://127.0.0.1:28018/health
```

Wait for a healthy status before opening http://127.0.0.1:28018/ in Chromium. For deployment, place a single instance behind HTTPS at the root of its **own origin**. Preserve the public Host header. Terminate TLS at the proxy, enforce request limits there, and keep the container port private. Never forward requests to a local machine. The guest cookie requires a secure context. Only the application route and its same-origin assets and API should be reachable. No runtime network downloads are required.

| Setting | Behavior |
|---|---|
| PORT | Uvicorn listens on all container interfaces, default 8012. Compose publishes only to loopback. |
| RESOLVE_DATA | Writable directory, default /data. Mount a dedicated named volume owned by UID/GID 10001. |
| RESOLVE_HOST_PORT | Compose host port, default 28018. |
| RESOLVE_IMAGE | Local image name for Compose and the smoke test. |
| CHECK_CPUS | Optional test-only CPU quota, default 1. |

The public build pins base manifests and installs locked dependencies. It downloads the [Apache-licensed model](../NOTICE.md) at build time, checks both SHA-256 digests and embeds them. The image includes the [Apache license](APACHE-2.0.txt) and UI notices under /licenses. Use Docker's normal cache or add `--no-cache` to a direct image build. The app will fail startup if MiniLM cannot be initialized. Only the private local app supports Ollama and optional Qwen.

## Runtime and state

The React production bundle calls FastAPI on the same origin. A single Python process runs the CPU encoder. It embeds each new question on the server, caches only policy embeddings in public mode, filters the active SQLite policies by workspace and returns the top three cosine matches. SQLite FTS5 indexes are populated and checked on startup and health requests. A model error fails the request. The server never silently switches to keyword retrieval. The extractive gate uses the unchanged local 0.40 threshold and instruction checks. The small synthetic evaluation in the README shows both unnecessary refusals and unsupported replies. Human review is required.

Each visitor gets a separate SQLite file with a server-generated session, private review history and fictional Cedar and Harbor fixtures. Only the workspace can be selected. Each guest has a reviewer role limited to its own data. A secure, HttpOnly, same-site cookie expires after one hour. The server enforces expiry and sweeps expired files on startup and every minute. There can be up to 256 guest databases, 32 additional questions and 80 drafts per guest. API writes require same-origin JSON, a content length of at most 4096 bytes and the application header. Requests have a 20-second application deadline. Uvicorn limits concurrency to 24 and idle keep-alive to five seconds. Log lines carry an opaque request ID, status and duration. Disable logging of cookies and request bodies at the proxy as well.

A dedicated named volume preserves unexpired sessions and decisions across container replacement. Without a persistent mount the guest data is lost when the writable filesystem is replaced, including a redeploy, or a restart or sleep that discards the filesystem. New guests then receive fresh fixtures. The UI warns of resets. No uploads, draft edits, credentials, external messages, or remote generation services are supported. Enter fictional questions only.

## API and walkthrough

Send `Content-Type: application/json` and `X-ResolveAI: local` on POST. The header is a request guard shared with the React client. Only the session cookie authenticates a guest.

| Route | Purpose |
|---|---|
| GET /health | Returns service resolveai and status ok (200) when the model, SQLite and FTS5 are ready. Database unavailability returns 503. No inference runs here. |
| POST /api/guest | Send an empty JSON object for a fresh secure session. |
| GET or POST /api/session | Read the server profile or select a workspace with `{"workspace":"harbor"}`. |
| GET /api/tickets or /api/tickets/{id} | Read the active inbox or a ticket with its messages, drafts and history. |
| POST /api/questions | Submit `{"question":"How long do I have to return an unused jacket?"}`. Returns a new ticket reference, ranked passages, scores and cited version with the draft. |
| POST /api/tickets/{id}/drafts | Send `{"mode":"extractive"}` to regenerate a draft. |
| GET /api/passages/{id} or /api/drafts/{id} | Open the authorized source or stored draft. |
| POST /api/drafts/{id}/reviews | Send `{"revision":1,"decision":"approved"}` or reject with `rejected`. A transaction checks the role-scoped draft, citation, current version, exact quote and pending revision. |

Try the sample question in both workspaces. Open the source for the 14-day Cedar and 30-day Harbor answers. Approve one, reload, then try a student discount. An unsupported draft has no selected citation. Another guest cannot read or review the first guest's draft.

## Verification, shutdown and rollback

From the repository root, install Node 24, Python 3.12 and uv for the test harness.

```sh
make model build
web/node_modules/.bin/playwright install chromium
make test smoke browser expanded
docker build -f Dockerfile.public -t resolveai-public:local .
.venv/bin/python scripts/check_public.py
```

The Docker smoke test uses random loopback ports, temporary containers and a unique volume. It verifies a committed review with a separate SQLite connection, reattaches the same volume to a new container on a changed port and then checks that a fresh filesystem resets state. It exercises the React workflow with independent desktop and mobile browser contexts. For a deployed instance, run `node web/public.mjs "$PUBLIC_HTTPS_URL"` with the exact HTTPS root including the trailing slash.

Before updating a running Compose instance, tag its image with a rollback tag and retain the existing volume. For example, with the default image name, use `docker tag resolveai-public:local resolveai-public:previous`. Roll back with `RESOLVE_IMAGE=resolveai-public:previous docker compose -f compose.public.yaml up -d --no-build --force-recreate`. If the previous revision has an incompatible schema, use a separate empty guest volume and disclose the reset. Stop only this deployment with `docker compose -f compose.public.yaml down`. This keeps the volume.
