# ResolveAI

**[Open ResolveAI](https://cyash24f3-resolveai.onrender.com/)** · **[Redis-backed staging](https://cyash24f3-resolveai-staging.onrender.com/)** · **[Browser edition](https://cyash24f3.github.io/ResolveAI/)**

No sign-in is required. Please use fictional details only. Both Docker workspaces serve React, FastAPI, SQLite FTS5 and CPU MiniLM. A free service may take about a minute to wake after 15 minutes of inactivity.

![ResolveAI with a customer thread, suggested reply and supporting policy](docs/workspace/after-desktop.png)

## Try the support workspace

1. Open the return policy in the suggested reply. Check the exact passage, version and highlighted 14-day window.
2. Select **Compare in Harbor** to see how the other workspace answers the same sample ticket. Harbor’s policy allows 30 days.
3. Approve or reject a reply, then check **Review history**. Decisions are saved without sending email.
4. Choose **Try an example** and submit a student discount question. Inspect why the answer was withheld. Similarity measures relevance and cannot establish correctness.

Each guest session lasts up to one hour. Production stores guest data on temporary disk and resets when the service sleeps, restarts or redeploys. [Staging](https://cyash24f3-resolveai-staging.onrender.com/) uses the [separate Redis implementation](https://github.com/cyash24f3/ResolveAI/tree/design/review-workspace) to preserve the guest’s SQLite data through those events within the same session. The two services have independent sessions.

[Workspace screenshots and UI checks](docs/workspace/README.md) · [Docker release guide](docs/PUBLIC-DOCKER.md)

ResolveAI helps a support reviewer decide whether a policy answers a customer's question. It retrieves passages from one fictional workspace, quotes the strongest match and lets the reviewer inspect the exact source before making a decision. It never sends mail.

![Guest inbox with a 14-day return policy, its citation and the three closest Cedar passages](docs/guest.png)

## Try the separate browser edition

1. Open the first ticket and select **Return policy · v1**. Cedar allows returns within 14 days of delivery.
2. Switch to **Harbor** with the same question. Its window is 30 days.
3. Replace the customer question with “How many days after delivery can I send my unopened purchase back?” and select **Ask**. Try a student discount next. The inbox should withhold that reply.
4. Approve or reject a supported quote. Open **History**, reload the tab or use **Reset** to clear both workspaces.

The browser edition runs MiniLM on your device using ONNX Runtime Web. On a cold visit, a small keyword ranker looks for policy terms in the question while the semantic model downloads. A progress bar shows the model transfer. Allow about 20 MiB over a compressed connection and more than a minute on slower networks. A current browser with WebAssembly SIMD and gzip decompression is recommended. If the model fails to load, keyword mode stays available with a retry button. It can miss paraphrases. Decisions are bound to the question, workspace, ticket and cited version. No API key, login, remote inference or running local server is needed.

Both workspaces are public fixtures. The latest question and up to 50 review decisions use tab-scoped session storage. A new independent session starts clean. This simulates review and provides no access control. Use fictional data only.

## Architecture

```mermaid
flowchart LR
  Q[Question] --> W[Select workspace]
  W --> B[Browser MiniLM and static vectors]
  W --> L[FastAPI and SQLite]
  L --> S[MiniLM or FTS5]
  S --> G[Evidence and instruction checks]
  B --> G
  G --> A[Quote with versioned source or abstain]
  A --> R[Human review]
```

The browser [build script](scripts/guest.py) reads a freshly seeded temporary database. It stores one 384-dimensional unit vector per active passage. The [query encoder](web/guest/search.js) checks WordPiece tokens against all 16 indexed texts at startup. Both paths cap input at 256 tokens, mean-pool unpadded hidden states and L2-normalize. The browser filters by workspace before computing cosine similarity and displays the top three. It quotes the first passage at or above 0.38 cosine similarity, with extra refusal rules for instruction overrides and unsupported promotions. Scores are similarities, not probabilities.

The full local edition adds a FastAPI service, SQLite FTS5 indexes, demo roles, document imports, version history, editable drafts and transactional review checks. An import that changes a cited version blocks approval of the stale draft. The local system trusts its demo account selector. Keep it on loopback.

## Local quick start

Use Python 3.12, uv, Node.js 24 with npm, Make, curl and Git. Run from the repository root.

```sh
git clone https://github.com/cyash24f3/ResolveAI.git
cd ResolveAI
make model build
make start
curl -fsS http://127.0.0.1:8012/health
# When done
make stop
```

Open http://127.0.0.1:8012/ while running. Use `PORT=18012 make start` if occupied. The default database lives at `.run/resolveai.sqlite`. For keyword-only operation use `make core build` and `RETRIEVAL=keyword make start`. The model command downloads two pinned, checksum-verified files. See [third-party notices](NOTICE.md).

## Docker

With Docker Compose v2, run `make model` first to populate the read-only model mount. The container serves the UI and API together as a non-root user. The named volume retains SQLite across restarts.

```sh
PORT=28012 docker compose up --build -d
curl -fsS http://127.0.0.1:28012/health
PORT=28012 docker compose down
```

Allow startup to finish before checking health. Without weights the container can use FTS5. Keep the exposed port bound to localhost.

## API walkthrough

The [API guide](docs/API.md) covers cookies, headers, routes, failure codes and the database schema. Open the local interactive docs at http://127.0.0.1:8012/docs. Run this example using `.venv/bin/python` with a fresh demo database.

```python
import httpx

with httpx.Client(base_url="http://127.0.0.1:8012", headers={"X-ResolveAI": "local"}) as c:
    c.post("/api/session", json={"user": "cedar-reviewer"}).raise_for_status()
    draft = c.post("/api/tickets/1048/drafts", json={"mode": "extractive"}).raise_for_status().json()
    print(draft["answer"], [s["url"] for s in draft["sources"] if s["cited"]])
    assert c.get("/api/tickets/2048").status_code == 404
    c.post(f"/api/drafts/{draft['id']}/reviews", json={
        "revision": draft["revision"], "decision": "approved"
    }).raise_for_status()
```

The API health route checks database availability. The [static release marker](https://cyash24f3.github.io/ResolveAI/health.json) only identifies the published source revision. Test the browser interaction separately.

## Tests and benchmark

After `make model build`, install the matching browser and run the checks.

```sh
web/node_modules/.bin/playwright install chromium
make test smoke browser evaluate expanded
make docker-check
make guest
.venv/bin/python -m http.server 18914 --bind 127.0.0.1 -d .run/site
# In another terminal
node web/verify-guest.mjs http://127.0.0.1:18914/
```

The [expanded set](evaluation/expanded.jsonl) has **64 synthetic questions** split evenly across Cedar and Harbor, including six paired questions. It is separate from the original 16 cases. Each local backend ranks the active policies in a fresh database. Hit counts use 44 answerable questions before gating. Refusal counts use 20 unsupported questions. The [runner](evaluation/expanded.py) warms the index, clears cached query vectors between examples and records ranking, timing and failure tags under `.run/expanded`.

| Local backend | Hit at 1 | Hit at 3 | Correct refusals | False refusals | Queries with foreign results |
|---|---:|---:|---:|---:|---:|
| SQLite FTS5 | 35/44 | 40/44 | 6/20 | 2/44 | 0/64 |
| MiniLM | 42/44 | 44/44 | 16/20 | 5/44 | 0/64 |

These measurements describe a tiny English fixture set. Local MiniLM uses a 0.40 cutoff. Four unsupported questions still received replies. The browser edition has a different gate and these numbers do not measure it. Its temporary keyword search scores overlap with a small support vocabulary, weighting headings above body text. It withholds scores below 0.5. A close passage can address a different question. Review the citation and any manual edits.

## Optional local generation

The default is extractive. With Ollama and an already installed local Qwen model, run `make ollama` in one terminal. In another, use `OLLAMA_PORT=11492 OLLAMA_MODEL=qwen3.5:9b make start` after stopping any native instance from this checkout. Select a generation mode on the next draft. Model outputs can omit policy conditions. The validated strategy can fall back to the quote. The guest edition never invokes a generator.

## Publishing

CI checks main and pull requests on standard Linux runners with read-only repository permissions. From a clean, tested commit run `make model build guest`, serve and check the dedicated `.run/site` output as above. Publish only that reviewed directory including `.nojekyll` to the root of the Pages branch. The source revision in the marker comes from Git at build time. Never upload a local database, environment files or the rest of `.run`.
