# Local API and storage

FastAPI serves the UI at [the native root](http://127.0.0.1:8012/), [interactive API documentation](http://127.0.0.1:8012/docs) and [the generated OpenAPI schema](http://127.0.0.1:8012/openapi.json). For the concurrent Docker instance use host port 28012. [Route definitions](../app/main.py) and [the TypeScript client](../web/src/api.ts) are the implementation references.

## Request contract

Send `X-ResolveAI: local` on every mutation. Use a cookie jar. The server issues an eight-hour random, HttpOnly, SameSite Strict cookie on login and rotates it on account changes. Native and Compose services use separate cookie names. The optional `X-Demo-User` header detects stale tabs and cannot grant identity. No client workspace parameter is required. The four fictional accounts are `cedar-agent`, `cedar-reviewer`, `harbor-agent` and `harbor-reviewer`. This is a local role simulation. It provides no proof of real identity.

| Method and route | Access | Input and behavior |
|---|---|---|
| `GET /health` | Public | 200 with service `resolveai` and status `ok`. 503 with `unavailable` if required database reads fail. No model inference. |
| `POST /api/session` | Local | `{"user":"cedar-reviewer"}` selects a seeded identity. Returns the active retrieval configuration, default generation mode and optional provider name. |
| `GET /api/session` | Signed in | Returns the current user profile. |
| `GET /api/tickets` | Either role | Lists scoped tickets and latest status. |
| `GET /api/tickets/{tid}` | Either role | Returns messages, latest draft, supporting passages and review history. |
| `GET /api/search?q=return%20window` | Either role | Up to three active passages with ranking scores, version, body and protected source URL. Query length 1–1,000. |
| `GET /api/articles/{article}` | Either role | Active article passages, e.g. `cedar-returns`. |
| `GET /api/passages/{pid}` | Either role | Exact passage, including an archived version within the same workspace. |
| `POST /api/articles` | Reviewer | Multipart `slug`, `title` and `file`. Lowercase alphanumeric slug up to 48 characters. Returns article ID, version and `changed` flag. |
| `POST /api/tickets/{tid}/drafts` | Either role | Optional `{"mode":"extractive"}`, `grounded` or `validated`. Returns status, revision, answer, actual generation mode, reason and ranked sources. |
| `GET /api/drafts/{did}` | Either role | Saved answer, version-bound sources, cited flags and current staleness. |
| `PATCH /api/drafts/{did}` | Either role | `{"revision":1,"answer":"Edited reply"}` on a pending draft increments the revision. |
| `POST /api/drafts/{did}/reviews` | Reviewer | `{"revision":1,"decision":"approved","note":"Verified source"}`. Also accepts `rejected`. Note up to 500 characters. One decision per draft. |

HTTP 401 indicates a missing or expired session. HTTP 403 indicates a role or request-header failure. A foreign ID returns 404. HTTP 409 signals stale state, a duplicate decision or an identity mismatch. HTTP 413 covers large requests and 422 covers invalid fields, files or unexpected query parameters. A refusal is a saved `abstained` draft with a reason, no answer and no selected citations. A quote fallback can still be pending and includes an explanation. Candidate passages are visible for inspection even when no citation was selected.

## Example

Use the [README walkthrough](../README.md#api-walkthrough) for a complete approval and direct-ID denial. To compare modes locally, start the [optional model](../README.md#optional-local-generation) and use a rehearsal database. Each POST creates a new draft and supersedes the previous pending one.

```python
import httpx

with httpx.Client(base_url="http://127.0.0.1:8012", headers={"X-ResolveAI": "local"}, timeout=30) as client:
    client.post("/api/session", json={"user": "cedar-agent"}).raise_for_status()
    for mode in ("extractive", "grounded", "validated"):
        response = client.post("/api/tickets/1048/drafts", json={"mode": mode})
        draft = response.raise_for_status().json()
        print(mode, draft["generation"], draft["status"], draft["reason"])
        for source in draft["sources"]:
            if source["cited"]:
                print(client.get(source["url"]).raise_for_status().json()["body"])
```

## Database schema

[The repeatable SQL definition](../app/schema.sql) is authoritative. [setup](../app/database.py) seeds absent workspaces inside a transaction. Each new deployment uses a separate database.

```mermaid
erDiagram
  WORKSPACES ||--o{ USERS : contains
  USERS ||--o{ SESSIONS : owns
  WORKSPACES ||--o{ TICKETS : receives
  TICKETS ||--|{ MESSAGES : includes
  TICKETS ||--o{ DRAFTS : has
  USERS ||--o{ DRAFTS : authors
  WORKSPACES ||--o{ ARTICLES : maintains
  ARTICLES ||--|{ VERSIONS : records
  VERSIONS ||--|{ PASSAGES : contains
  PASSAGES ||--o{ CITATIONS : supports
  DRAFTS ||--o{ CITATIONS : ranks
  DRAFTS ||--o| REVIEWS : receives
  USERS ||--o{ REVIEWS : decides
```

- `articles.active` chooses the current version. The version key is `(article, number)`. Passages reference this pair and keep page and section metadata. Separate Cedar and Harbor FTS5 virtual tables contain only current rows. Their row IDs match passage IDs.
- `citations` uses `(draft, passage)` as its primary key. Each candidate stores rank, score and a cited flag. A citation keeps pointing to the old passage after a reimport.
- `drafts.revision` guards saved edits. Regeneration creates another row. `reviews.draft` is unique. [change](../app/workflow.py) runs a pending-state check, revision comparison, policy check, status transition and decision insert inside one immediate write transaction.
- `sessions` stores only token hashes and expiry times. The application performs workspace filtering in SQL. There is no database row-level security layer. Use only fictional data.
