// The OptOut board's "What this changes": the stopped mail's own row, then the two mails that still come.
import type React from "react";
import { Check, CircleStop, FileText, Lock, MailX } from "lucide-react";
import { copy } from "@/lib/presentation/copy";

export function Changes(p: { stopped: string }): React.JSX.Element {
  const rows = [
    { label: p.stopped, icon: MailX, kept: false },
    { label: copy("optout.changes.signin"), icon: Lock, kept: true },
    { label: copy("optout.changes.account"), icon: FileText, kept: true },
  ];
  return (
    <section className="text-start">
      <h2 className="eyebrow mb-1">{copy("optout.changes.title")}</h2>
      <ul className="list">
        {rows.map((row) => (
          <li key={row.label} className="list-row items-center px-0">
            <span className="rounded-field bg-base-200 text-base-content/70 grid size-9 place-items-center">
              <row.icon size={20} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="list-col-grow text-base-content min-w-0 font-semibold">{row.label}</span>
            <span className={`badge badge-sm badge-soft h-auto ${row.kept ? "badge-success" : ""}`}>
              {row.kept ? <Check size={14} aria-hidden /> : <CircleStop size={14} aria-hidden />}
              {copy(row.kept ? "optout.changes.still" : "optout.changes.stopped")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
