// *Stop This Change* on Overview, and its answer. It stays mounted once the change is stopped or out, so the answer is announced.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { CircleStop } from "lucide-react";
import { stopFact } from "./stop-actions";
import { useWritable } from "../_shell/writable";

export function StopFact(p: {
  setKey: string;
  /** The row's head, which names what the press stops. */
  headId: string;
  head: string;
  /** Whether a press would stop something. */
  open: boolean;
  /** What the row's own state answers, or `null` where its head says it all. */
  answer: string | null;
  words: { action: string; consequence: string; refused: string };
}): React.JSX.Element {
  const [pressed, setPressed] = useState<"no" | "answered" | "refused">("no");
  const [pending, startTransition] = useTransition();
  const open = useWritable() && p.open;
  const stop = (): void =>
    startTransition(async () => setPressed((await stopFact(p.setKey).catch(() => false)) ? "answered" : "refused"));
  const refused = open && pressed === "refused";

  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      {open ? (
        <>
          <button type="button" className="btn btn-ghost text-warning min-h-11" onClick={stop} disabled={pending} aria-busy={pending || undefined} aria-describedby={p.headId} data-testid="overview-fact-stop">
            {pending ? <span className="loading loading-spinner loading-sm" aria-hidden /> : <CircleStop size={20} strokeWidth={1.75} aria-hidden />}
            {p.words.action}
          </button>
          <p className="text-sm text-base-content/70">{p.words.consequence}</p>
        </>
      ) : null}
      {/* Always mounted so screen readers announce the answer when it arrives. */}
      <p role="status" className={`text-sm ${refused ? "text-error" : "text-base-content/70"}`}>
        {refused ? p.words.refused : (p.answer ?? (pressed === "answered" ? <span className="sr-only">{p.head}</span> : null))}
      </p>
    </div>
  );
}
