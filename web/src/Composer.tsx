import { useState } from "react";
import {
  X,
  Check,
  RotateCw,
  Feather,
  ArrowLeftRight,
  ArrowUpRight,
  ShieldCheck,
  FileText,
  MessageSquarePlus,
  CircleAlert,
  Pencil,
  Save,
} from "lucide-react";
import { type Strategy, type Draft, type Source, type User } from "./api";
import { states } from "./shared";
export function Composer({
  draft,
  user,
  mode,
  setMode,
  generate,
  open,
  compare,
  commit,
}: {
  draft: Draft | null;
  user: User;
  mode: Strategy;
  setMode: (mode: Strategy) => void;
  generate: () => void;
  open: (s: Source) => void;
  compare?: () => void;
  commit: (data: object, edit: boolean) => void;
}) {
  const [text, setText] = useState(draft?.answer ?? ""),
    [note, setNote] = useState(""),
    [add, setAdd] = useState(false);
  const editable = draft?.status === "pending" && !draft.stale;
  const changed = text !== draft?.answer;
  const review = (decision: string) =>
    commit({ decision, note, revision: draft?.revision }, false);
  return (
    <section className="composer">
      <div className="draftHead">
        <h3>
          <Feather />
          {draft?.status === "abstained" ? "Reply withheld" : "Suggested reply"}
        </h3>
        {draft && draft.revision > 1 && (
          <span className="revision">v{draft.revision}</span>
        )}
        <span className="spacer" />
        {user.generator_model ? (
          <label
            className="strategy"
            title={"For the next draft · " + user.generator_model}
          >
            Next draft
            <select
              aria-label="Next draft mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as Strategy)}
            >
              <option value="extractive">Extractive</option>
              <option value="grounded">Grounded LLM</option>
              <option value="validated">Validated LLM</option>
            </select>
          </label>
        ) : null}
        {draft && (
          <button className="regen" onClick={generate}>
            <RotateCw />
            Regenerate
          </button>
        )}
      </div>
      {user.generator_model && mode !== "extractive" && (
        <p className="modeHelp">
          {mode === "validated"
            ? "Invalid citations or missing policy terms trigger a quote."
            : "Invalid citations withhold the reply."}{" "}
          Check all claims against the evidence.
        </p>
      )}
      {!draft && (
        <div className="empty">
          <p>Find the relevant policy and draft a reply.</p>
          <button className="primary" onClick={generate}>
            <Feather />
            Generate draft
          </button>
        </div>
      )}
      {draft?.reason && (
        <p className="alert">
          <CircleAlert />
          {draft.reason}
        </p>
      )}
      {draft?.stale && (
        <p className="alert">
          <CircleAlert />A cited policy changed. Regenerate to use the latest
          version.
        </p>
      )}
      {draft?.answer && (
        <>
          <div className="editor">
            <textarea
              aria-label="Draft reply"
              readOnly={user.public || !editable}
              value={text}
              maxLength={4000}
              onChange={(e) => setText(e.target.value)}
              rows={3}
            />
            <div className="row citations">
              {draft.sources
                .filter((s) => s.cited)
                .map((s) => (
                  <button key={s.id} onClick={() => open(s)}>
                    <FileText />
                    {s.title} · v{s.version} <ArrowUpRight />
                  </button>
                ))}
              <span className="spacer" />
              {compare && (
                <button
                  className="compare"
                  onClick={compare}
                  title="Switch workspaces and open the matching sample ticket"
                >
                  <ArrowLeftRight />
                  Compare in {user.workspace === "cedar" ? "Harbor" : "Cedar"}
                </button>
              )}
              {!user.public && editable && (
                <small>
                  <Pencil />
                  Editable
                </small>
              )}
            </div>
          </div>
          {editable && add && (
            <input
              autoFocus
              className="note"
              placeholder="Add an internal review note"
              aria-label="Review note"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          <div className="actions">
            {user.public && (
              <small className="safe">
                <ShieldCheck />
                No email sent
              </small>
            )}
            {!editable ? (
              <strong tabIndex={-1} className={draft.status}>
                {
                  states[
                    draft.stale && draft.status === "pending"
                      ? "stale"
                      : draft.status
                  ]
                }
              </strong>
            ) : changed ? (
              <>
                <button onClick={() => setText(draft.answer)}>
                  Discard changes
                </button>
                <span className="spacer" />
                <button
                  className="primary"
                  disabled={!text.trim()}
                  onClick={() =>
                    commit({ answer: text, revision: draft.revision }, true)
                  }
                >
                  <Save />
                  Save changes
                </button>
              </>
            ) : user.role === "agent" ? (
              <span>Awaiting reviewer decision</span>
            ) : (
              <>
                {!user.public && (
                  <button onClick={() => setAdd(!add)}>
                    <MessageSquarePlus />
                    {add ? "Hide note" : "Add note"}
                  </button>
                )}
                <span className="spacer" />
                <button className="outline" onClick={() => review("rejected")}>
                  <X />
                  Reject
                </button>
                <button className="primary" onClick={() => review("approved")}>
                  <Check />
                  Approve
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
