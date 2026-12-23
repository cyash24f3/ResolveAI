import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export const states: Record<string, string> = {
  pending: "Needs review",
  approved: "Approved",
  rejected: "Rejected",
  abstained: "Insufficient evidence",
  open: "Open",
  superseded: "Superseded",
  stale: "Source changed",
};
export const cap = (str: string) => str.charAt(0).toUpperCase() + str.slice(1);
export function Avatar({ name, id }: { name: string; id: number }) {
  return (
    <span aria-hidden="true" className={"avatar tone" + (id % 8)}>
      {name
        .split(" ")
        .map((x) => x[0])
        .join("")}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <div className="between">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
