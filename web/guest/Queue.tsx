import { useState, useEffect, useRef } from "react";
import { X, Inbox, SlidersHorizontal, Search, CircleCheck } from "lucide-react";
import { type Summary } from "../src/api";
import { Avatar, states } from "../src/shared";
export function Queue({
  tickets,
  tid,
  choose,
}: {
  tickets: Summary[];
  tid: number;
  choose: (id: number) => void;
}) {
  const [q, setQuery] = useState(""),
    [filter, setFilter] = useState("all");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !document.querySelector("dialog") &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          (e.target as HTMLElement)?.tagName,
        )
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  const visible = tickets.filter(
    (t) =>
      (filter === "all" || (t.status || "open") === filter) &&
      [t.customer, t.subject, t.preview, t.id]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <aside className="queue">
      <div className="tools">
        <div className="row">
          <Inbox className="accent" />
          <h2>Inbox</h2>
          <b className="count">{visible.length}</b>
          <span className="spacer" />
          <label className="select icon" title="Filter tickets">
            <SlidersHorizontal />
            <select
              aria-label="Filter tickets"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All tickets</option>
              {["open", "pending", "approved", "rejected", "abstained"].map(
                (s) => (
                  <option value={s} key={s}>
                    {states[s]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <div className="search">
          <Search />
          <input
            ref={search}
            aria-label="Search tickets"
            placeholder="Search tickets"
            value={q}
            onChange={(e) => setQuery(e.target.value)}
          />
          {q ? (
            <button onClick={() => setQuery("")} aria-label="Clear search">
              <X />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
        {filter !== "all" && (
          <button className="pill" onClick={() => setFilter("all")}>
            {states[filter]}
            <X />
          </button>
        )}
      </div>
      <nav aria-label="Tickets">
        {visible.map((t) => (
          <button
            key={t.id}
            className={"ticket " + (t.id === tid ? "active" : "")}
            aria-current={t.id === tid}
            onClick={() => choose(t.id)}
          >
            <Avatar name={t.customer} id={t.id} />
            <span className="summary">
              <span className="between">
                <strong>{t.customer}</strong>
                <small>{t.received}</small>
              </span>
              <span className="subject">{t.subject}</span>
              <small>{t.preview}</small>
            </span>
            {t.status === "approved" ? (
              <CircleCheck className="done" />
            ) : (
              !t.status && <i className="unread" />
            )}
          </button>
        ))}
        {!visible.length && (
          <div className="empty">
            No matching tickets.{" "}
            <button
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </nav>
    </aside>
  );
}
