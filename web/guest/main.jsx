import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Trees,
  Anchor,
  ChevronDown,
  RotateCcw,
  FileText,
  Check,
  ArrowUpRight,
  Inbox,
  BookOpen,
  History,
  MessagesSquare,
  Cpu,
  ShieldCheck,
  Search,
} from "lucide-react";
import { Queue } from "../src/Inbox";
import { Avatar, Modal, states, cap } from "../src/shared";
import "@fontsource-variable/inter/index.css";
import "../src/style.css";
import "./guest.css";
import { rank, resource, keyword } from "./search";

const key = "resolveai.guest.v1";
function read() {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}
function Guest({ tickets, passages }) {
  const [saved] = useState(read);
  const [ws, setWs] = useState(saved.ws || "cedar"),
    [idx, setIdx] = useState(saved.idx || 0);
  const [query, setQuery] = useState(saved.query || tickets[0].preview);
  const [input, edit] = useState(query);
  const [history, record] = useState(saved.history || []);
  const [pane, show] = useState("ticket"),
    [dialog, open] = useState(null);
  const [progress, update] = useState(0);
  const [semantic, display] = useState(null),
    [error, fail] = useState(false),
    [temporary, warn] = useState(false);
  const ticket = tickets[idx],
    base = ws === "cedar" ? 1048 : 2048;
  const matches = history.filter((h) => h.ws === ws);
  const result = semantic || keyword(passages, ws, query);
  const latest = matches.find(
    (h) =>
      h.query === query &&
      h.idx === idx &&
      h.article === result.sources[0].article &&
      h.version === result.sources[0].version,
  );
  const source = result?.sources[0];
  const status = result?.refuse ? "abstained" : latest?.decision || "pending";
  const dirty = input.trim() !== query;
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify({ ws, idx, query, history }));
    } catch {
      warn(true);
    }
  }, [ws, idx, query, history]);
  useEffect(() => {
    let active = true;
    rank(passages, ws, query, update)
      .then((r) => {
        if (active) display(r);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [ws, query, passages]);
  function ask(text, workspace = ws, i = idx) {
    if (workspace !== ws || text !== query) display(null);
    setQuery(text);
    edit(text);
    setIdx(i);
    setWs(workspace);
    show("ticket");
    open(null);
  }
  function review(decision) {
    if (!source || result.refuse || dirty || latest) return;
    record(
      [
        {
          ws,
          idx,
          query,
          decision,
          article: source.article,
          version: source.version,
          at: Date.now(),
        },
        ...history,
      ].slice(0, 50),
    );
  }
  function reset() {
    record([]);
    ask(tickets[0].preview, "cedar", 0);
  }
  const close = () => open(null);
  return (
    <div className={"layout guest " + pane}>
      <header>
        <div className="brand">
          <MessagesSquare />
          ResolveAI
        </div>
        <div className="divide" />
        <label className="workspace select">
          {ws === "cedar" ? <Trees /> : <Anchor />}
          {cap(ws)}
          <ChevronDown />
          <select
            aria-label="Workspace"
            value={ws}
            onChange={(e) => ask(input.trim() || query, e.target.value)}
          >
            <option value="cedar">Cedar</option>
            <option value="harbor">Harbor</option>
          </select>
        </label>
        <span className="spacer" />
        <span className="local">
          <i />
          Guest reviewer
        </span>
        <button aria-label="Review history" onClick={() => open("history")}>
          <History />
          <span>History ({matches.length})</span>
        </button>
        <button aria-label="Reset demo" onClick={() => open("reset")}>
          <RotateCcw />
          <span>Reset</span>
        </button>
      </header>
      <div className="strip">
        <span>Browser edition</span>{" "}
        <span>
          Fictional data · {temporary ? "In memory only" : "Saved in this tab"}
        </span>
        <button onClick={() => open("about")}>How it works</button>
      </div>
      <div className="panes">
        <Queue
          tickets={tickets.map((t, i) => ({
            ...t,
            id: base - i,
            status:
              matches.find((h) => h.idx === i && h.query === t.preview)
                ?.decision || null,
          }))}
          tid={base - idx}
          choose={(id) => ask(tickets[base - id].preview, ws, base - id)}
        />
        <main key={ws + idx}>
          <div className="row ticketHead">
            <button className="back" onClick={() => show("list")}>
              <Inbox />
              Inbox
            </button>
            <span className="tid">#{base - idx}</span>
            <span className={"pill " + (dirty || !result ? "" : status)}>
              {dirty
                ? "Edited question"
                : result
                  ? states[status]
                  : error
                    ? "Unavailable"
                    : "Searching"}
            </span>
            <span className="spacer" />
            <button className="showEvidence" onClick={() => show("sources")}>
              <BookOpen />
              Sources
            </button>
          </div>
          <h1>{ticket.subject}</h1>
          <article className="message">
            <Avatar name={ticket.customer} id={base - idx} />
            <strong>{ticket.customer}</strong>
            <time>{ticket.received}</time>
          </article>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim()) ask(input.trim());
            }}
          >
            <textarea
              aria-label="Customer question"
              maxLength={600}
              value={input}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (input.trim()) ask(input.trim());
                }
              }}
            />
            <div className="between">
              <small>Try your own question or switch workspace.</small>
              <button
                type="submit"
                className="primary"
                disabled={!input.trim() || !dirty}
              >
                <Search />
                Ask
              </button>
            </div>
          </form>
          <section aria-live="polite">
            {result.lexical && (
              <div className="loading" role="status">
                {error ? (
                  <>
                    MiniLM could not load. Using keyword search.
                    <button
                      className="outline"
                      onClick={() => location.reload()}
                    >
                      Retry
                    </button>
                  </>
                ) : (
                  <>
                    Keyword search · Loading MiniLM {progress}%
                    <progress
                      aria-label="Model download"
                      max="100"
                      value={progress}
                    />
                  </>
                )}
              </div>
            )}
            {dirty ? (
              <p className="muted">
                Ask to find the closest policy for this question.
              </p>
            ) : result.refuse ? (
              <div className="alert">
                <ShieldCheck />
                No reliable policy supports this request. Reply withheld for
                manual review.
              </div>
            ) : (
              <div className="composer">
                <div className="draftHead">
                  <h3>
                    <MessagesSquare />
                    Draft reply
                  </h3>
                  <span className="spacer" />
                  <span className="modeTag">
                    {result.lexical ? "Keyword · Extractive" : "Extractive"}
                  </span>
                </div>
                <div className="editor">
                  <p data-testid={result.lexical ? "keyword-answer" : "answer"}>
                    {source.body}
                  </p>
                  <div className="citations">
                    <button onClick={() => open(source)}>
                      <FileText />
                      {source.title} · v{source.version}
                      <ArrowUpRight />
                    </button>
                  </div>
                </div>
                <div className="actions">
                  {latest ? (
                    <>
                      <ShieldCheck />
                      {states[latest.decision]} by guest
                      <button onClick={() => open("history")}>
                        View history
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="outline"
                        onClick={() => review("rejected")}
                      >
                        Reject
                      </button>
                      <span className="spacer" />
                      <button
                        className="primary"
                        onClick={() => review("approved")}
                      >
                        <Check />
                        Approve
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
          <div className="hint">
            <ShieldCheck />
            Demo only. No email is sent.
          </div>
        </main>
        <aside className="evidence">
          <button className="back" onClick={() => show("ticket")}>
            ← Ticket
          </button>
          <h2>{cap(ws)} policies</h2>
          <p className="subtitle">
            {dirty
              ? "Ask to update matches."
              : result.lexical
                ? "Keyword overlap · preliminary matches"
                : "Top passages by cosine similarity"}
          </p>
          {!dirty &&
            result?.sources.map((p, i) => (
              <button
                key={p.id}
                className={"source " + (!i && !result.refuse ? "cited" : "")}
                onClick={() => open(p)}
              >
                <span className="row">
                  <span className="number">{i + 1}</span>
                  <strong>{p.title}</strong>
                  <ArrowUpRight />
                </span>
                <span className="meta">
                  {p.section} · v{p.version}
                </span>
                <span className="quote">{p.body}</span>
                <span className="row score">
                  <span className="meter">
                    <i style={{ width: Math.max(0, p.score * 100) + "%" }} />
                  </span>
                  {p.score.toFixed(3)}
                  {!i && !result.refuse && (
                    <span className="citedLabel">
                      <Check />
                      Cited
                    </span>
                  )}
                </span>
              </button>
            ))}
        </aside>
      </div>
      <footer>
        <span>
          <Cpu />
          {result.lexical ? "Keyword search" : "MiniLM · 384 dimensions"}
        </span>
        <span className="spacer" />
        <a href="./licenses.txt">Licenses</a>
        <a href="https://github.com/cyash24f3/ResolveAI">
          Source code <ArrowUpRight />
        </a>
      </footer>
      {dialog === "about" && (
        <Modal title="Browser edition" close={close}>
          <p>
            Select a fictional ticket, edit the question and ask. Switch between
            Cedar and Harbor to compare their policies. Open a citation before
            approving or rejecting the quote.
          </p>
          <p>
            Keyword search runs while MiniLM downloads. MiniLM then ranks the
            passages on this device. Low scores and flagged requests withhold
            the draft. Matches can be wrong. The last 50 decisions stay in this
            tab. This is a simulation with public data, so avoid personal
            information.
          </p>
          <p>
            Run the full app locally with Docker for SQLite, role checks,
            imports, editing and version changes. Qwen is optional and local
            only.
          </p>
        </Modal>
      )}
      {dialog === "reset" && (
        <Modal title="Reset guest inbox?" close={close}>
          <p>
            Clear this tab’s questions and review history for both workspaces.
          </p>
          <button className="primary" onClick={reset}>
            Clear and reset
          </button>
        </Modal>
      )}
      {dialog === "history" && (
        <Modal title={cap(ws) + " review history"} close={close}>
          {!matches.length && <p>No decisions in this workspace yet.</p>}
          {matches.map((h) => (
            <article key={h.at}>
              <strong>
                {states[h.decision]} · {h.article} · v{h.version}
              </strong>
              <p>{h.query}</p>
              <small>{new Date(h.at).toLocaleString()}</small>
              <button onClick={() => ask(h.query, ws, h.idx)}>
                Open ticket <ArrowUpRight />
              </button>
            </article>
          ))}
        </Modal>
      )}
      {dialog?.body && (
        <Modal title={dialog.title} close={close}>
          <p>
            {dialog.article} · v{dialog.version} · Passage #{dialog.id}
          </p>
          <strong>{dialog.section}</strong>
          <blockquote>{dialog.body}</blockquote>
          <small>
            {dialog.keyword ? "Keyword overlap" : "Cosine similarity"}{" "}
            {dialog.score.toFixed(3)}
          </small>
        </Modal>
      )}
    </div>
  );
}
const root = createRoot(document.getElementById("root"));
resource("index.json")
  .then((r) => r.json())
  .then((data) => root.render(<Guest {...data} />))
  .catch(() =>
    root.render(
      <div className="alert">
        Policies unavailable.{" "}
        <button onClick={() => location.reload()}>Retry</button>
      </div>,
    ),
  );
