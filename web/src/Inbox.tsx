import { useState, useEffect, useRef } from "react";
import {
  X,
  ChevronDown,
  SlidersHorizontal,
  Search,
  Trees,
  Anchor,
  Upload,
  CircleCheck,
  CircleHelp,
  Clock3,
  Ban,
  CircleSlash,
  CheckCheck,
  Inbox,
  UserRound,
} from "lucide-react";
import { type User, type Summary } from "./api";
import { Avatar, states, cap } from "./shared";

export function Topbar({
  user,
  switchTo,
  upload,
  guide,
  privacy,
}: {
  user: User;
  switchTo: (id: string) => void;
  upload: () => void;
  guide: () => void;
  privacy: () => void;
}) {
  return (
    <header>
      <div className="brand">
        <svg viewBox="0 0 36 36" aria-hidden="true" fill="currentColor">
          <path d="M3 3h17a11.5 11.5 0 0 1 5 21.85L33 33h-9L13 22h-2l-8-8z" />
          <path d="M3 18l8 8v7H3z" />
          <path
            d="m3 12 8 8 11-11"
            fill="none"
            stroke="var(--paper)"
            strokeWidth="3.7"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        <span>
          Resolve<span>AI</span>
        </span>
      </div>
      <span className="divider" />
      <label className="workspace select" title="Switch policy workspace">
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
        <button onClick={upload} aria-label="Import policy">
          <Upload />
          <span className="wide">Import policy</span>
        </button>
      )}
      <button onClick={guide} aria-label="Review guide" className="guide">
        <CircleHelp />
        <span className="wide">Review guide</span>
      </button>
      <span className="divider wide" />
      {user.public ? (
        <button
          className="profile"
          onClick={privacy}
          aria-label="Guest reviewer, session and privacy"
        >
          <span className="avatar">
            <UserRound />
          </span>
          <span className="wide">Guest reviewer</span>
          <ChevronDown className="wide" />
        </button>
      ) : (
        <label className="profile select">
          <Avatar name={user.name} id={9} />
          <span className="wide">
            {user.name} · {cap(user.role)}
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
  seen,
  readAll,
  query,
  setQuery,
  filter,
  setFilter,
}: {
  tickets: Summary[];
  tid: number;
  choose: (id: number) => void;
  seen: Set<number>;
  readAll: () => void;
  query: string;
  setQuery: (value: string) => void;
  filter: string;
  setFilter: (value: string) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    function focusSearch(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !document.querySelector("dialog") &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          (e.target as HTMLElement)?.tagName,
        ) &&
        search.current?.offsetWidth
      ) {
        e.preventDefault();
        search.current.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  const showUnread = tickets.some((t) => !t.status && !seen.has(t.id));
  return (
    <aside className="queue" aria-label="Support inbox">
      <div className="tools">
        <div className="row paneTitle">
          <Inbox />
          <h2 tabIndex={-1}>Inbox</h2>
          <span className="count" aria-live="polite">
            {tickets.length}
          </span>
          <span className="spacer" />
          <label className="select filter" title="Filter tickets">
            <SlidersHorizontal />
            {filter === "all"
              ? "All tickets"
              : filter === "unread"
                ? "Unread"
                : filter === "abstained"
                  ? "Withheld"
                  : states[filter]}
            <ChevronDown />
            <select
              aria-label="Filter tickets"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All tickets</option>
              <option value="unread">Unread</option>
              {["open", "pending", "approved", "rejected", "abstained"].map(
                (s) => (
                  <option key={s} value={s}>
                    {states[s]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <div className="row find">
          <div className="search">
            <Search />
            <input
              ref={search}
              aria-label="Search tickets"
              placeholder="Search inbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
              }}
              onFocus={() => setFocus(true)}
              onBlur={() => setFocus(false)}
            />
            {query ? (
              <button
                onClick={() => {
                  setQuery("");
                  search.current?.focus();
                }}
                aria-label="Clear search"
              >
                <X />
              </button>
            ) : (
              !focus && <kbd>/</kbd>
            )}
          </div>
          <button
            className="readAll"
            disabled={!showUnread}
            title="Mark visible tickets as read"
            aria-label="Mark visible tickets as read"
            onClick={readAll}
          >
            <CheckCheck />
          </button>
        </div>
      </div>
      <nav aria-label="Tickets">
        {tickets.map((t) => {
          const unread = !t.status && !seen.has(t.id);
          return (
            <button
              key={t.id}
              className={
                "ticket" +
                (t.id === tid ? " active" : "") +
                (unread ? " unread" : "")
              }
              aria-current={t.id === tid}
              onClick={() => choose(t.id)}
            >
              <Avatar name={t.customer} id={t.id} />
              <span className="summary">
                <span className="between">
                  <strong>{t.customer}</strong>
                  <time>{t.received}</time>
                </span>
                <span className="subject">{t.subject}</span>
                <span className="preview">{t.preview}</span>
              </span>
              <span
                className="indicator"
                role="img"
                aria-label={unread ? "Unread" : states[t.status || "open"]}
                title={unread ? "Unread" : states[t.status || "open"]}
              >
                {unread ? (
                  <i />
                ) : t.status === "approved" ? (
                  <CircleCheck />
                ) : t.status === "rejected" ? (
                  <Ban />
                ) : t.status === "abstained" ? (
                  <CircleSlash />
                ) : t.status === "pending" ? (
                  <Clock3 />
                ) : null}
              </span>
            </button>
          );
        })}
        {!tickets.length && (
          <div className="empty">
            No matching tickets.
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
