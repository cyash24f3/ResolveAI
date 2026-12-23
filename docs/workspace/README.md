# ResolveAI workspace preview

This frontend branch builds on the guest persistence branch. It leaves all deployed applications and server code unchanged. The screenshots below use the sample ticket and responses from isolated Docker containers with the original and revised frontends.

| View | Before | After |
|---|---|---|
| Desktop · 1440 × 900 | [Original](before-desktop.png) | [Redesign](after-desktop.png) |
| Laptop · 1280 × 720 | [Original](before-laptop.png) | [Redesign](after-laptop.png) |
| Mobile · 390 × 844 | [Original](before-mobile.png) | [Redesign](after-mobile.png) |
| Mobile inbox | [Original](before-mobile-inbox.png) | [Redesign](after-mobile-inbox.png) |
| Mobile evidence | [Original](before-mobile-evidence.png) | [Redesign](after-mobile-evidence.png) |
| Exact passage | [Original](before-citation.png) | [Redesign](after-citation.png) |

![The review workspace with a Cedar ticket, suggested reply and supporting passage](after-desktop.png)

## Run an isolated preview

From this branch at the repository root, use a free loopback port and a new container. The preview uses temporary SQLite files and bundled CPU MiniLM. No external database or cloud credentials are required.

```sh
docker build -f Dockerfile.public -t resolveai-public:review-design .
docker run --rm --name resolveai-ui-demo -p 127.0.0.1:28474:8012 resolveai-public:review-design
```

Open [the local preview](http://127.0.0.1:28474/). Stop the foreground command with Ctrl+C to remove that temporary container.

## Walk through the review

- Open the return citation to check its wording and version. Compare in Harbor opens the matching built-in ticket in the other workspace. It does not copy the current guest’s messages between workspaces.
- Choose Try an example, select the discount question and press Ask. Inspect the withheld response and the uncited search results.
- Approve or reject a draft. Regenerate it, make another decision and open both entries under Review history. No email is sent.
- Press / to search the desktop inbox. Search and status filters also narrow previous and next navigation. Unread markers track unopened sample tickets in this page session. Guest privacy explains expiry and storage.
- At mobile widths, Inbox and Evidence switch the active view. Ticket returns to the conversation.

## Test the preview

With Node 24 and Playwright Chromium available, run these commands from another terminal. Both suites use fresh guests and write fictional records to the local container.

```sh
npm ci --prefix web --ignore-scripts --no-audit --no-fund
node web/public.mjs http://127.0.0.1:28474/
node web/review.mjs http://127.0.0.1:28474/
```

The second suite checks keyboard navigation and focus return, visible actions, workflow states, overflow and axe-core accessibility rules. These automated checks use Chromium and complement manual visual review. They do not certify WCAG conformance.
