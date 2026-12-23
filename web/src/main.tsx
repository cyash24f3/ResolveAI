import { createRoot } from "react-dom/client";
import { Topbar, Queue } from "./Inbox";
import { Guide, type Panel } from "./Guide";
import { Composer } from "./Composer";
import { Evidence, Passage } from "./Evidence";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/source-serif-4/index.css";
import "./style.css";
import { useState, useEffect, useRef, useLayoutEffect } from "react";
import {
  X,
  ChevronDown,
  ChevronLeft,
  FileText,
  ArrowUpRight,
  LoaderCircle,
  CornerDownRight,
  Upload,
  ChevronUp,
  BookOpen,
  ArrowUp,
  MessageCircleQuestion,
} from "lucide-react";
import {
  api,
  login,
  type Draft,
  type Ticket,
  type Source,
  type User,
  type Summary,
  type Strategy,
} from "./api";
import { Avatar, Modal, states, cap } from "./shared";
const mobile = () => window.matchMedia("(max-width: 960px)").matches;

function App() {
  const [user, setUser] = useState<User>(),
    [tickets, setTickets] = useState<Summary[]>([]),
    [ticket, setTicket] = useState<Ticket>();
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [pane, setPane] = useState("ticket");
  const [source, setSource] = useState<Source>(),
    [previous, setPrevious] = useState<Draft>(),
    [upload, setUpload] = useState(false),
    [notice, setNotice] = useState("");
  const [mode, setMode] = useState<Strategy>("extractive");
  const [question, setQuestion] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [seen, setSeen] = useState<Set<number>>(() => new Set());
  const center = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusAfter = useRef<HTMLElement | null>(null);
  const subject = useRef<HTMLHeadingElement>(null);

  const previousPane = useRef(pane);
  useLayoutEffect(() => {
    // While native dialogs are open the rest of the document is inert.
    // Keep the originating control until the last asynchronous dialog closes.
    if (!busy && !source && !previous) {
      if (previousPane.current !== pane && mobile()) {
        document
          .querySelector<HTMLElement>(
            pane === "sources"
              ? ".evidence .back"
              : pane === "list"
                ? ".queue h2"
                : "main .back",
          )
          ?.focus();
      } else if (focusAfter.current && focusAfter.current !== document.body) {
        const target = focusAfter.current;
        if (target.isConnected && !target.matches(":disabled")) {
          target.focus({ preventScroll: true });
        } else {
          const result =
            document.querySelector<HTMLElement>(".actions strong") ??
            document.querySelector<HTMLElement>(".editor textarea") ??
            subject.current;
          result?.focus({ preventScroll: true });
        }
      }
      focusAfter.current = null;
      previousPane.current = pane;
    }
  }, [busy, pane, source, previous]);
  useEffect(() => {
    if (ticket) {
      setSeen((old) => new Set(old).add(ticket.id));
      if (!mobile())
        document
          .querySelector("nav button.active")
          ?.scrollIntoView({ block: "nearest" });
    }
  }, [ticket?.id]);
  function clearFilters() {
    setFilter("all");
    setQuery("");
  }
  function useExample(text: string) {
    setQuestion(text);
    setPanel(null);
    setPane("ticket");
    requestAnimationFrame(() => input.current?.focus());
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    if (!document.activeElement?.closest("dialog")) {
      focusAfter.current = document.activeElement as HTMLElement;
    }
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Request failed. Please retry.",
      );
    } finally {
      setBusy("");
    }
  }
  async function load(id: number, first = false) {
    const path = "tickets/" + id;
    let item = await api<Ticket>(path);
    if (first && !item.draft) {
      await api(path + "/drafts", "POST", { mode: "extractive" });
      item = await api<Ticket>(path);
    }
    setTickets(await api<Summary[]>("tickets"));
    setTicket(item);
  }
  function start(id?: string, paired = false) {
    run("Opening inbox", async () => {
      const account = id ? await login(id) : await api<User>("session");
      // Hide the previous workspace even if the new inbox fails to load.
      if (id) setTicket(undefined);
      const list = await api<Summary[]>("tickets");
      const same = user?.workspace === account.workspace;
      if (!same) {
        clearFilters();
        setQuestion("");
      }
      // Only match the built-in sample in the new inbox. No API request copies a message.
      const counterpart =
        paired && ticket
          ? list.find(
              (t) =>
                t.customer === ticket.customer &&
                t.subject === ticket.subject &&
                t.preview === ticket.messages[0].body,
            )
          : undefined;

      await load(
        same && ticket
          ? ticket.id
          : (counterpart?.id ?? account.last_ticket ?? list[0].id),
        true,
      );
      setUser(account);
      setPane("ticket");
    });
  }
  useEffect(() => start(), []);
  useEffect(() => {
    center.current?.scrollTo(0, 0);
  }, [ticket?.id]);
  const close = () => {
    setPanel(null);
    setSource(undefined);
    setPrevious(undefined);
    setUpload(false);
    setError("");
  };
  const showSource = (s: Source) =>
    run("Opening source", async () => {
      setSource(await api<Source>("passages/" + s.id));
      setPrevious(undefined);
    });
  const choose = (id: number) =>
    run("Opening ticket", async () => {
      await load(id);
      setPane("ticket");
    });
  const draft = ticket?.draft;
  const visible = tickets.filter(
    (t) =>
      (filter === "all" ||
        (filter === "unread"
          ? !t.status && !seen.has(t.id)
          : (t.status || "open") === filter)) &&
      [t.customer, t.subject, t.preview, t.id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const idx = visible.findIndex((t) => t.id === ticket?.id);
  const position =
    idx < 0 ? visible.findIndex((t) => t.id < (ticket?.id ?? 0)) : idx;
  const next = idx < 0 ? position : idx + 1;
  const prev =
    idx < 0 ? (position === -1 ? visible.length : position) - 1 : idx - 1;

  const status =
    draft?.stale && draft.status === "pending"
      ? "stale"
      : draft?.status || "open";
  const banner = error && (
    <div className="banner" role="alert">
      {error}
      <button onClick={() => location.reload()}>Reload</button>
      <button aria-label="Dismiss error" onClick={() => setError("")}>
        <X />
      </button>
    </div>
  );
  return (
    <>
      <div className={"layout " + pane} inert={!!busy}>
        {ticket && (
          <a className="skip" href="#conversation">
            Skip to conversation
          </a>
        )}
        {user && (
          <Topbar
            user={user}
            switchTo={start}
            upload={() => setUpload(true)}
            guide={() => setPanel("guide")}
            privacy={() => setPanel("privacy")}
          />
        )}
        {!upload && banner}
        {notice && (
          <div className="banner success" role="status">
            {notice}
            <button aria-label="Dismiss" onClick={() => setNotice("")}>
              <X />
            </button>
          </div>
        )}
        {ticket && user && (
          <div className="panes">
            <Queue
              key={user.workspace}
              tickets={visible}
              tid={ticket.id}
              choose={choose}
              seen={seen}
              readAll={() =>
                setSeen((old) => new Set([...old, ...visible.map((t) => t.id)]))
              }
              query={query}
              setQuery={setQuery}
              filter={filter}
              setFilter={setFilter}
            />
            <main aria-label="Conversation">
              <div className="row ticketHead paneTitle">
                <button
                  className="back"
                  onClick={() => setPane("list")}
                  aria-label="Inbox"
                >
                  <ChevronLeft />
                  Inbox
                </button>
                <span className="tid">
                  <span className="wide">Ticket </span>
                  <span>#{ticket.id}</span>
                </span>
                <span role="status" className={"status " + status}>
                  <i />
                  {states[status]}
                </span>
                <span className="spacer" />
                <span className="position">
                  {idx >= 0 ? idx + 1 + " of " + visible.length : ""}
                </span>
                <button
                  disabled={!visible[prev]}
                  aria-label="Previous ticket"
                  title="Previous ticket"
                  onClick={() => choose(visible[prev].id)}
                >
                  <ChevronUp />
                </button>
                <button
                  disabled={!visible[next]}
                  aria-label="Next ticket"
                  title="Next ticket"
                  onClick={() => choose(visible[next].id)}
                >
                  <ChevronDown />
                </button>
                <button
                  className="showEvidence"
                  onClick={() => setPane("sources")}
                  aria-label="Show evidence"
                >
                  <BookOpen />
                  <span>Evidence</span>
                </button>
              </div>
              <div
                className="conversation"
                id="conversation"
                ref={center}
                tabIndex={0}
                role="region"
                aria-label="Messages and suggested reply"
              >
                <div className="letter">
                  <h1 ref={subject} tabIndex={-1}>
                    {ticket.subject}
                  </h1>
                  <article aria-label="Customer messages">
                    {ticket.messages.map((m, i) => (
                      <div className="message" key={m.id}>
                        {!i ? (
                          <>
                            <Avatar name={ticket.customer} id={ticket.id} />
                            <div className="sender">
                              <strong>{ticket.customer}</strong>
                              <span>{ticket.email}</span>
                            </div>
                          </>
                        ) : (
                          <>
                            <CornerDownRight />
                            <strong>Follow-up</strong>
                          </>
                        )}
                        <time>{m.sent}</time>
                        <p>{m.body}</p>
                      </div>
                    ))}
                  </article>
                  <Composer
                    key={
                      ticket.id +
                      "-" +
                      draft?.id +
                      "-" +
                      draft?.revision +
                      "-" +
                      draft?.status
                    }
                    compare={
                      user.public && (ticket.id === 1048 || ticket.id === 2048)
                        ? () =>
                            start(
                              (user.workspace === "cedar"
                                ? "harbor"
                                : "cedar") +
                                "-" +
                                user.role,
                              true,
                            )
                        : undefined
                    }
                    user={user}
                    mode={mode}
                    setMode={setMode}
                    draft={draft ?? null}
                    open={showSource}
                    generate={() =>
                      run("Retrieving evidence and drafting", async () => {
                        await api("tickets/" + ticket.id + "/drafts", "POST", {
                          mode,
                        });
                        await load(ticket.id);
                      })
                    }
                    commit={(data, edit) =>
                      run(
                        edit ? "Saving draft" : "Recording review",
                        async () => {
                          await api(
                            "drafts/" + draft?.id + (edit ? "" : "/reviews"),
                            edit ? "PATCH" : "POST",
                            data,
                          );
                          await load(ticket.id);
                        },
                      )
                    }
                  />
                  {!user.public && (
                    <footer>
                      <span>
                        {cap(draft?.retrieval || user.retrieval)} search
                      </span>
                      <span aria-label="Actual generation mode">
                        {draft?.generation === "abstained"
                          ? "Withheld"
                          : cap(draft?.generation || mode)}{" "}
                        ·{" "}
                        {draft && draft.revision > 1 ? "Edited" : "Local demo"}
                      </span>
                      <a href="/docs" target="_blank" rel="noreferrer">
                        API docs <ArrowUpRight />
                      </a>
                    </footer>
                  )}
                </div>
              </div>
              {user.public && (
                <form
                  className="guestAsk"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (question.trim().length < 3) return;
                    run("Searching policies", async () => {
                      const next = await api<{ ticket: number }>(
                        "questions",
                        "POST",
                        { question },
                      );
                      clearFilters();
                      await load(next.ticket);
                      setQuestion("");
                      focusAfter.current = subject.current;
                    });
                  }}
                >
                  <div className="between askLabel">
                    <label htmlFor="question">
                      <MessageCircleQuestion />
                      Ask a policy question
                      <span className="sr"> · {cap(user.workspace)}</span>
                    </label>
                    <button type="button" onClick={() => setPanel("examples")}>
                      Try an example
                      <ChevronDown />
                    </button>
                  </div>
                  <div className="row queryField">
                    <input
                      id="question"
                      ref={input}
                      placeholder={
                        "Ask about " + cap(user.workspace) + "’s policies…"
                      }
                      value={question}
                      minLength={3}
                      maxLength={500}
                      required
                      onChange={(e) => setQuestion(e.target.value)}
                      aria-describedby="privacy"
                    />
                    <button
                      className="primary ask"
                      disabled={question.trim().length < 3}
                      aria-label="Ask"
                    >
                      Ask <ArrowUp />
                    </button>
                  </div>
                  <div className="row privacy" id="privacy">
                    <span>Fictional details only.</span>
                    <button type="button" onClick={() => setPanel("privacy")}>
                      Guest privacy
                    </button>
                  </div>
                </form>
              )}
            </main>
            <Evidence
              ticket={ticket}
              open={showSource}
              back={() => setPane("ticket")}
              explain={() => setPanel("rank")}
              history={(id) =>
                run("Reading history", async () =>
                  setPrevious(await api<Draft>("drafts/" + id)),
                )
              }
            />
          </div>
        )}
      </div>
      {panel && user && (
        <Guide
          key={panel}
          user={user}
          draft={draft}
          panel={panel}
          examples={() => setPanel("examples")}
          useExample={useExample}
          close={close}
        />
      )}
      {busy && (
        <div className={"busy" + (user ? "" : " initial")} role="status">
          <LoaderCircle />
          {busy}…
        </div>
      )}
      {source && (
        <Modal title={source.title} close={close}>
          <p className="muted">
            {source.article} · v{source.version} · Passage #{source.id}
            {source.page ? " · Page " + source.page : ""}
          </p>
          <h3>{source.section}</h3>
          <blockquote>
            <Passage body={source.body} />
          </blockquote>
          <div className="between">
            <span className="pill">
              {source.active === source.version
                ? "Active version"
                : "Archived version"}
            </span>
            <a href={source.url} target="_blank" rel="noreferrer">
              Source JSON <ArrowUpRight />
            </a>
          </div>
        </Modal>
      )}
      {previous && (
        <Modal
          title={
            "Draft " +
            (ticket!.history.length -
              ticket!.history.findIndex((h) => h.id === previous.id)) +
            " · " +
            states[previous.status]
          }
          close={close}
        >
          <p>{previous.answer || previous.reason}</p>
          {previous.sources
            .filter((s) => s.cited)
            .map((s) => (
              <button key={s.id} onClick={() => showSource(s)}>
                <FileText />
                {s.title} · v{s.version}
              </button>
            ))}
        </Modal>
      )}
      {upload && (
        <Modal title={"Import policy · " + cap(user!.workspace)} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              run("Indexing policy", async () => {
                const result = await api<{
                  article: string;
                  version: number;
                  changed: boolean;
                }>("articles", "POST", data);
                setUpload(false);
                await load(ticket!.id);
                setNotice(
                  result.article +
                    " v" +
                    result.version +
                    (result.changed ? " indexed" : " already indexed"),
                );
              });
            }}
          >
            <p>
              Use the same article key to replace an existing policy. This can
              make pending drafts stale.
            </p>
            <label>
              Article key
              <input
                name="slug"
                placeholder="returns"
                required
                pattern="[a-z0-9]{1,48}"
              />
            </label>
            <label>
              Policy title
              <input
                name="title"
                placeholder="Return policy"
                required
                maxLength={100}
              />
            </label>
            <label>
              Text, Markdown or text PDF · 1 MB max
              <input type="file" name="file" required accept=".txt,.md,.pdf" />
            </label>
            {banner}
            <button disabled={!!busy} className="primary">
              <Upload />
              Import policy
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
