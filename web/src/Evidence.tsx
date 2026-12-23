import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  History,
  ArrowUpRight,
  Link2,
  Info,
  FileText,
  Check,
  X,
  Clock3,
} from "lucide-react";
import { type Ticket, type Source } from "./api";
import { states } from "./shared";

// Highlight concrete policy terms without rewriting or shortening the passage.
export function Passage({ body }: { body: string }) {
  const terms = body.split(
    /(\b\d+(?:[–-]\d+)? (?:business )?(?:days?|minutes?|hours?)\b)/gi,
  );
  return (
    <>{terms.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
  );
}

export function Evidence({
  ticket,
  open,
  history,
  back,
  explain,
}: {
  ticket: Ticket;
  open: (s: Source) => void;
  history: (id: number) => void;
  back: () => void;
  explain: () => void;
}) {
  const draft = ticket.draft;
  const rows = draft?.sources || [];
  const semantic = draft?.retrieval === "semantic";
  return (
    <aside className="evidence" aria-label="Policy evidence">
      <div className="paneTitle row">
        <button className="back" onClick={back} aria-label="Ticket">
          <ChevronLeft />
          Ticket
        </button>
        <BookOpen />
        <h2>Policy evidence</h2>
        <span className="spacer" />
        <button
          aria-label="How ranking works"
          title="How ranking works"
          onClick={explain}
        >
          <Info />
        </button>
      </div>
      <div className="evidenceBody" key={ticket.id}>
        {!rows.length ? (
          <p className="muted">
            {draft
              ? "No passages matched."
              : "Generate a draft to see matching policy passages."}
          </p>
        ) : (
          <>
            <div className="ranking between">
              <span>{semantic ? "Semantic search" : "Keyword search"}</span>
              <span>{semantic ? "Similarity" : "Relevance"}</span>
            </div>
            {rows.map((s) => (
              <button
                key={s.id}
                className={"source" + (s.cited ? " cited" : "")}
                onClick={() => open(s)}
              >
                <span className="sourceTitle">
                  <FileText />
                  <strong>{s.title}</strong>
                  <span className="score">
                    {s.score.toFixed(3)}
                    <span className="sr">
                      {semantic ? " cosine similarity" : " keyword relevance"}
                    </span>
                  </span>
                </span>
                <span className="meta">
                  {s.section} · v{s.version}
                  {s.page ? " · p. " + s.page : ""}
                </span>
                {!!s.cited && (
                  <>
                    <span className="quote">
                      <Passage body={s.body} />
                    </span>
                    <span className="between citeRow">
                      <span>
                        <Link2 />
                        Cited in reply
                      </span>
                      <span>
                        View source <ArrowUpRight />
                      </span>
                    </span>
                  </>
                )}
                {!s.cited && <span className="sr">Open passage {s.rank}</span>}
              </button>
            ))}
            <p className="scoreHelp">
              {semantic
                ? "Similarity measures relevance to the question. It does not predict answer accuracy."
                : "Results are ranked by keyword relevance."}
            </p>
          </>
        )}
        <section className="history">
          <h3>
            <History />
            Review history
          </h3>
          {!ticket.history.length && <p className="muted">No drafts yet.</p>}
          {ticket.history.map((h, i) => (
            <button key={h.id} onClick={() => history(h.id)} className="event">
              <span className={"eventDot " + h.status}>
                {h.status === "approved" ? (
                  <Check />
                ) : h.status === "rejected" ? (
                  <X />
                ) : (
                  <Clock3 />
                )}
              </span>
              <span>
                <strong>
                  {h.reviewer
                    ? states[h.status] + " by " + h.reviewer
                    : h.status === "abstained"
                      ? "Draft withheld"
                      : h.status === "superseded"
                        ? "Draft superseded"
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
      </div>
    </aside>
  );
}
