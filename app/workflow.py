from fastapi import HTTPException

from .generation import compose
from .retrieval import SOURCE, linked


def required(row):
    if not row:
        raise HTTPException(404, "Not found in this workspace.")
    return dict(row)


def get_draft(db, ws, did):
    draft = required(
        db.execute(
            """SELECT d.* FROM drafts d JOIN tickets t ON t.id=d.ticket
        WHERE t.workspace=? AND d.id=?""",
            (ws, did),
        ).fetchone()
    )
    query = SOURCE.replace("SELECT p.*", "SELECT c.cited,c.score,c.rank,p.*")
    rows = db.execute(
        query
        + """ JOIN citations c ON c.passage=p.id
        WHERE a.workspace=? AND c.draft=? ORDER BY c.rank""",
        (ws, did),
    )
    draft["sources"] = [linked(r) for r in rows]
    draft["stale"] = any(r["active"] != r["version"] for r in draft["sources"] if r["cited"])
    return draft


def ticket(db, ws, tid):
    result = required(
        db.execute("SELECT * FROM tickets WHERE workspace=? AND id=?", (ws, tid)).fetchone()
    )
    result["messages"] = [
        dict(r) for r in db.execute("SELECT * FROM messages WHERE ticket=? ORDER BY id", (tid,))
    ]
    result["history"] = [
        dict(r)
        for r in db.execute(
            """SELECT d.id,d.status,d.created,u.name author,
        r.created reviewed,r.note,reviewer.name reviewer FROM drafts d JOIN users u ON d.author=u.id
        LEFT JOIN reviews r ON r.draft=d.id LEFT JOIN users reviewer ON reviewer.id=r.reviewer
        WHERE d.ticket=? ORDER BY d.id DESC""",
            (tid,),
        )
    ]
    result["draft"] = get_draft(db, ws, result["history"][0]["id"]) if result["history"] else None
    return result


def create_draft(db, user, tid, search, generator, k=3, strategy=None, *, public=False):
    ws = user["workspace"]
    item = ticket(db, ws, tid)
    question = " ".join(m["body"] for m in item["messages"])
    mode, rows = search.find(db, ws, question, k)
    answer, gen, reason = compose(question, mode, rows, generator, strategy)
    with db:
        db.execute("BEGIN IMMEDIATE")
        current = ticket(db, ws, tid)
        if current["draft"] != item["draft"]:
            raise HTTPException(409, "Draft or sources changed. Reload this ticket.")
        db.execute(
            "UPDATE drafts SET status='superseded' WHERE ticket=? AND status='pending'", (tid,)
        )
        did = None
        if public:
            did = db.execute("SELECT next_draft FROM guest_state").fetchone()[0]
            db.execute("UPDATE guest_state SET next_draft=next_draft+1, last_ticket=?", (tid,))
        did = db.execute(
            """INSERT INTO drafts(id,ticket,author,answer,status,retrieval,generation,reason)
            VALUES(?,?,?,?,?,?,?,?)""",
            (
                did,
                tid,
                user["id"],
                answer.answer,
                "abstained" if answer.insufficient else "pending",
                mode,
                gen,
                reason,
            ),
        ).lastrowid
        db.executemany(
            "INSERT INTO citations VALUES(?,?,?,?,?)",
            [
                (did, r["id"], i, r["score"], int(r["id"] in answer.source_ids))
                for i, r in enumerate(rows, 1)
            ],
        )
    return get_draft(db, ws, did)


def change(db, user, did, revision, answer=None, decision=None, note="", *, public=False):
    with db:
        db.execute("BEGIN IMMEDIATE")
        draft = get_draft(db, user["workspace"], did)
        if draft["status"] != "pending" or draft["revision"] != revision:
            raise HTTPException(
                409, "This draft was changed or already reviewed. Reload the ticket."
            )
        if decision != "rejected" and (
            draft["stale"] or not any(r["cited"] for r in draft["sources"])
        ):
            raise HTTPException(409, "Evidence changed. Regenerate before approval.")
        if public:
            cited = [r for r in draft["sources"] if r["cited"]]
            if (
                draft["stale"]
                or len(cited) != 1
                or cited[0]["rank"] != 1
                or cited[0]["body"] != draft["answer"]
                or draft["generation"] != "extractive"
                or draft["retrieval"] != "semantic"
                or not decision
                or answer is not None
            ):
                raise HTTPException(409, "Invalid or stale evidence.")
            db.execute("UPDATE guest_state SET last_ticket=?", (draft["ticket"],))
        if decision:
            db.execute(
                """UPDATE drafts SET status=? WHERE id=? AND status='pending'""", (decision, did)
            )
            db.execute(
                "INSERT INTO reviews(draft,reviewer,decision,note) VALUES(?,?,?,?)",
                (did, user["id"], decision, note),
            )
        else:
            db.execute("UPDATE drafts SET answer=?,revision=revision+1 WHERE id=?", (answer, did))
    return get_draft(db, user["workspace"], did)
