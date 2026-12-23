import { createRoot } from "react-dom/client";
import { Topbar, Queue } from "./Inbox";
import { Composer } from "./Composer";
import { Evidence } from "./Evidence";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { useState, useEffect, useRef } from "react";
import {
  X,
  ChevronDown,
  ChevronLeft,
  Clock3,
  FileText,
  ArrowUpRight,
  ShieldCheck,
  LoaderCircle,
  Database,
  CornerDownRight,
  Upload,
  ChevronUp,
  Cpu,
  CircleCheck,
  PanelRight,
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
  const center = useRef<HTMLElement>(null);
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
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
  function start(id?: string) {
    run("Opening inbox", async () => {
      const account = id ? await login(id) : await api<User>("session");
      const list = await api<Summary[]>("tickets");
      const same = user?.workspace === account.workspace;
      setUser(account);
      setTickets(list);
      setTicket(undefined);
      await load(
        same && ticket ? ticket.id : (account.last_ticket ?? list[0].id),
        true,
      );
      setPane("ticket");
    });
  }
  useEffect(() => start(), []);
  useEffect(() => {
    center.current?.scrollTo(0, 0);
  }, [ticket?.id]);
  const close = () => {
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
  const idx = tickets.findIndex((t) => t.id === ticket?.id);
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
        {user && (
          <Topbar user={user} switchTo={start} upload={() => setUpload(true)} />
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
              tickets={tickets}
              tid={ticket.id}
              choose={choose}
            />
            <main ref={center}>
              <div className="row ticketHead">
                <button className="back" onClick={() => setPane("list")}>
                  <ChevronLeft />
                  Inbox
                </button>
                <span className="tid">#{ticket.id}</span>
                <span className={"pill " + status}>
                  {status === "pending" ? (
                    <Clock3 />
                  ) : status === "approved" ? (
                    <CircleCheck />
                  ) : null}
                  {states[status]}
                </span>
                <span className="spacer" />
                <button
                  className="showEvidence"
                  onClick={() => setPane("sources")}
                  aria-label="Show evidence"
                >
                  <PanelRight />
                </button>
                <button
                  disabled={!idx}
                  aria-label="Previous ticket"
                  onClick={() => choose(tickets[idx - 1].id)}
                >
                  <ChevronUp />
                </button>
                <button
                  disabled={idx === tickets.length - 1}
                  aria-label="Next ticket"
                  onClick={() => choose(tickets[idx + 1].id)}
                >
                  <ChevronDown />
                </button>
              </div>
              {user.public && (
                <form
                  className="guestAsk"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run("Searching policies on the server", async () => {
                      const next = await api<{ ticket: number }>(
                        "questions",
                        "POST",
                        { question },
                      );
                      await load(next.ticket);
                    });
                  }}
                >
                  <label htmlFor="question">
                    Ask a policy question · {cap(user.workspace)}
                  </label>
                  <div className="row">
                    <input
                      id="question"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      minLength={3}
                      maxLength={500}
                      required
                      placeholder="How long do I have to return an unused item?"
                    />
                    <button
                      type="submit"
                      className="primary"
                      disabled={question.trim().length < 3}
                    >
                      Ask
                    </button>
                  </div>
                  <small>
                    Fictional details only.{" "}
                    {user.persistent
                      ? "Guest data survives restarts and expires one hour after you start."
                      : "Guest data expires in one hour and may reset on restart."}
                  </small>
                </form>
              )}
              <h1>{ticket.subject}</h1>
              <article>
                {ticket.messages.map((m, i) => (
                  <div className="message" key={m.id}>
                    {!i ? (
                      <>
                        <Avatar name={ticket.customer} id={ticket.id} />
                        <div>
                          <strong>{ticket.customer}</strong>
                          <small>{ticket.email}</small>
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
                  run(edit ? "Saving draft" : "Recording review", async () => {
                    await api(
                      "drafts/" + draft?.id + (edit ? "" : "/reviews"),
                      edit ? "PATCH" : "POST",
                      data,
                    );
                    await load(ticket.id);
                  })
                }
              />
              <p className="hint">
                <ShieldCheck />
                {user.public
                  ? "Review saved on the server when approved or rejected."
                  : "Reviews are saved locally."}{" "}
                No reply is sent.
              </p>
            </main>
            <Evidence
              ticket={ticket}
              open={showSource}
              back={() => setPane("ticket")}
              history={(id) =>
                run("Reading history", async () =>
                  setPrevious(await api<Draft>("drafts/" + id)),
                )
              }
            />
          </div>
        )}
        {user && (
          <footer>
            <span title={user.model}>
              <Database />
              {cap(draft?.retrieval || user.retrieval)} search
              {user.dimensions &&
              (draft?.retrieval ?? user.retrieval) === "semantic"
                ? " · " + user.dimensions + "d"
                : ""}
            </span>
            <span aria-label="Actual generation mode">
              <Cpu />
              {draft?.generation === "abstained"
                ? "Withheld"
                : cap(draft?.generation || mode)}
              {draft && draft.revision > 1 ? " · edited" : ""}
            </span>
            <span className="spacer" />
            {user.public ? (
              <span>Server · MiniLM</span>
            ) : (
              <a href="/docs" target="_blank" rel="noreferrer">
                API docs <ArrowUpRight />
              </a>
            )}
          </footer>
        )}
      </div>
      {busy && (
        <div className="busy" role="status">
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
          <blockquote>{source.body}</blockquote>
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
          title={"Draft #" + previous.id + " · " + states[previous.status]}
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
