import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  History,
  ArrowUpRight,
  Link2,
} from "lucide-react";
import { type Ticket, type Source } from "./api";
import { states } from "./shared";
export function Evidence({
  ticket,
  open,
  history,
  back,
}: {
  ticket: Ticket;
  open: (s: Source) => void;
  history: (id: number) => void;
  back: () => void;
}) {
  const draft = ticket.draft;
  const rows = draft?.sources || [];
  return (
    <aside className="evidence">
      <button className="back" onClick={back}>
        <ChevronLeft />
        Ticket
      </button>
      <div className="row">
        <BookOpen className="accent" />
        <h2>Evidence</h2>
        <b className="count">{rows.length}</b>
      </div>
      {!rows.length && (
        <p className="muted">
          {draft
            ? "No passages matched."
            : "Generate a draft to see the policies used."}
        </p>
      )}
      {!!rows.length && (
        <p className="subtitle">
          Ranked by{" "}
          {draft?.retrieval === "semantic"
            ? "cosine similarity"
            : "keyword relevance"}
        </p>
      )}
      {rows.map((s) => (
        <button
          key={s.id}
          className={"source " + (s.cited ? "cited" : "")}
          onClick={() => open(s)}
        >
          <span className="row">
            <span className="number">{s.rank}</span>
            <strong>{s.title}</strong>
            <ArrowUpRight />
          </span>
          <span className="meta">
            {s.section} · v{s.version}
            {s.page ? " · p. " + s.page : ""}
          </span>
          {!!s.cited && <span className="quote">{s.body}</span>}
          <span className="row score">
            <span className="meter">
              <i
                style={{
                  width:
                    (draft?.retrieval === "semantic"
                      ? Math.max(0, s.score) * 100
                      : (s.score / (s.score + 1)) * 100) + "%",
                }}
              />
            </span>
            {s.score.toFixed(3)}
            {!!s.cited && (
              <span className="citedLabel">
                <Link2 /> Cited
              </span>
            )}
          </span>
        </button>
      ))}
      <section className="history">
        <h3>
          <History />
          Review history
        </h3>
        {!ticket.history.length && <p className="muted">No drafts yet.</p>}
        {ticket.history.map((h, i) => (
          <button key={h.id} onClick={() => history(h.id)} className="event">
            <span className="eventDot" />
            <span>
              <strong>
                {h.reviewer
                  ? states[h.status] + " by " + h.reviewer
                  : h.status === "abstained"
                    ? "Draft withheld"
                    : "Draft generated"}
              </strong>
              <small>
                Draft {ticket.history.length - i} ·{" "}
                {new Date(
                  (h.reviewed || h.created).replace(" ", "T") + "Z",
                ).toLocaleTimeString("en-US", {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </small>
              {h.note && <span>{h.note}</span>}
            </span>
            <ChevronRight />
          </button>
        ))}
      </section>
    </aside>
  );
}
