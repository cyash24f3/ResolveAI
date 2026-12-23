import { useState, useEffect, useRef } from "react";
import {
  X,
  Inbox,
  ChevronDown,
  SlidersHorizontal,
  Search,
  Trees,
  Anchor,
  Upload,
  CircleCheck,
} from "lucide-react";
import { type User, type Summary } from "./api";
import { Avatar, states, cap } from "./shared";
export function Topbar({
  user,
  switchTo,
  upload,
}: {
  user: User;
  switchTo: (id: string) => void;
  upload: () => void;
}) {
  return (
    <header>
      <div className="brand">
        <svg
          width="34"
          height="34"
          viewBox="0 0 34 34"
          fill="none"
          aria-hidden="true"
        >
          <rect width="34" height="34" rx="10" fill="#5046ed" />
          <path d="M8 9h18v6l-6 6h-6l-6 5V9Z" fill="white" />
          <path
            d="m12 15 3 3 7-7"
            stroke="#5046ed"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        ResolveAI
      </div>
      <div className="divide" />
      <label className="workspace select">
        {user.workspace === "cedar" ? <Trees /> : <Anchor />}
        {cap(user.workspace)}
        <ChevronDown />
        <select
          aria-label="Workspace"
          value={user.workspace}
          onChange={(e) => switchTo(e.target.value + "-" + user.role)}
        >
          <option value="cedar">Cedar</option>
          <option value="harbor">Harbor</option>
        </select>
      </label>
      <span className="spacer" />
      {!user.public && user.role === "reviewer" && (
        <button className="import" onClick={upload} aria-label="Import policy">
          <Upload /> <span>Import policy</span>
        </button>
      )}
      <span className="local">
        <i />
        {user.public ? "Server demo" : "Local demo"}
      </span>
      <div className="divide" />
      {user.public ? (
        <span className="guestName">Guest reviewer</span>
      ) : (
        <label className="profile select">
          <Avatar name={user.name} id={5} />
          <span>
            {user.name}
            <small>{cap(user.role)}</small>
          </span>
          <ChevronDown />
          <select
            aria-label="Demo role"
            value={user.role}
            onChange={(e) => switchTo(user.workspace + "-" + e.target.value)}
          >
            <option value="reviewer">Alex Morgan · Reviewer</option>
            <option value="agent">Sam Rivera · Agent</option>
          </select>
        </label>
      )}
    </header>
  );
}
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
