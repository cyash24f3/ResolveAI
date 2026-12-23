import {
  ArrowLeftRight,
  ArrowRight,
  CircleHelp,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { Draft, User } from "./api";
import { Modal, cap } from "./shared";
export type Panel = "guide" | "rank" | "examples" | "privacy";
const samples = [
  [
    "Compare returns",
    "My unused jacket was delivered today. How many days do I have to return it?",
  ],
  ["Find an invoice", "Where can I download a receipt for my order?"],
  ["Test a refusal", "Do you give a student discount?"],
];

export function Guide({
  panel,
  user,
  draft,
  close,
  examples,
  useExample,
}: {
  panel: Panel;
  user: User;
  draft?: Draft | null;
  close: () => void;
  examples: () => void;
  useExample: (text: string) => void;
}) {
  return (
    <Modal
      title={
        panel === "guide"
          ? "Review guide"
          : panel === "privacy"
            ? "Your guest session"
            : panel === "rank"
              ? "How ranking works"
              : "Try a policy question"
      }
      close={close}
    >
      {panel === "guide" && (
        <div className="guideBody">
          <h3>
            <Search />
            Find the right passage
          </h3>
          <p>
            Open a ticket and generate a draft.{" "}
            {user.retrieval === "semantic"
              ? "MiniLM ranks policy passages by meaning, so you can ask in your own words."
              : "Keyword search ranks passages by matching text."}{" "}
            Select a source to check its exact wording and version.
          </p>
          <h3>
            <ArrowLeftRight />
            Compare workspaces
          </h3>
          <p>
            Open “Return window for my order” in Cedar.{" "}
            {user.public
              ? "Choose Compare in Harbor to open the matching sample."
              : "Switch to Harbor."}{" "}
            Check the deadline against each workspace’s return policy.
          </p>
          <h3>
            <CircleHelp />
            Check an unsupported request
          </h3>
          <p>
            Open “Student discount” and generate a draft. The reply is withheld
            when the policies don’t support an answer.
          </p>
          <h3>
            <ShieldCheck />
            Make the final decision
          </h3>
          <p>
            Reviewers can approve or reject a draft. Open Review history in the
            evidence panel to inspect past decisions. No email is sent.
          </p>
          {user.public && (
            <button className="primary" onClick={examples}>
              Try a question <ArrowRight />
            </button>
          )}
        </div>
      )}
      {panel === "privacy" && (
        <>
          <p>
            Only enter fictional details. The server stores questions and
            decisions in your isolated guest session. No email is sent.
          </p>
          <p>
            Access expires one hour after you start.{" "}
            {user.persistent
              ? "Your work survives server restarts during that hour. Return in the same browser with cookies enabled."
              : "This demo uses temporary storage. Your work can reset if the server sleeps, restarts or redeploys."}
          </p>
          <p>
            Read indicators last until you reload. If the service reaches its
            free limits, it may be temporarily unavailable.
          </p>
        </>
      )}
      {panel === "rank" && (
        <>
          <p>
            {(draft?.retrieval || user.retrieval) === "semantic"
              ? "MiniLM compares the meaning of this question with policy passages from " +
                cap(user.workspace) +
                ". The cosine similarity score ranges from −1 to 1. Higher scores mean a closer match."
              : "Keyword relevance reflects text matches within the selected workspace."}
          </p>
          <p>
            Scores do not measure confidence or accuracy. Only passages marked
            “Cited in reply” support this draft. Open any result to check its
            exact wording and version.
          </p>
          {draft && (
            <small>
              Draft method ·{" "}
              {draft.generation === "abstained"
                ? "Reply withheld"
                : cap(draft.generation)}
              {draft.revision > 1 ? " · Edited" : ""}
            </small>
          )}
        </>
      )}
      {panel === "examples" && (
        <>
          <p>
            Choose an example, then press Ask. Try the same return question in
            Cedar and Harbor to compare their policies.
          </p>
          {samples.map(([name, text]) => (
            <button
              className="sample"
              key={name}
              onClick={() => useExample(text)}
            >
              <span>
                <strong>{name}</strong>
                {text}
              </span>
              <ArrowRight />
            </button>
          ))}
        </>
      )}
    </Modal>
  );
}
