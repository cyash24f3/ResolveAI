import { useState } from "react";
import {
  X,
  Check,
  RotateCw,
  Sparkles,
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
  commit,
}: {
  draft: Draft | null;
  user: User;
  mode: Strategy;
  setMode: (mode: Strategy) => void;
  generate: () => void;
  open: (s: Source) => void;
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
          <Sparkles />
          AI draft
        </h3>
        {draft && <span className="revision">v{draft.revision}</span>}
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
        ) : (
          <span className="modeTag" title="Exact policy quote">
            Extractive
          </span>
        )}
        {draft && (
          <button onClick={generate}>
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
            <Sparkles />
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
              ref={(el) => {
                if (el) {
                  el.style.height = "auto";
                  el.style.height = el.scrollHeight + "px";
                }
              }}
            />
            <div className="row citations">
              {draft.sources
                .filter((s) => s.cited)
                .map((s) => (
                  <button key={s.id} onClick={() => open(s)}>
                    <FileText />
                    {s.title} <span>[{s.rank}]</span>
                  </button>
                ))}
              <span className="spacer" />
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
            {!editable ? (
              <strong>{states[draft.stale ? "stale" : draft.status]}</strong>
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
