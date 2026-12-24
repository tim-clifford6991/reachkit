// SPEC §4 (2026-09-20, #908) — "Stop this page", and the words it answers in.
//
// Two rulings of that date meet on this one button:
//
//   · **"Every action answers."** Stop confirms or refuses in words on
//     screen. There is no optimistic arm: the line is set from what the
//     machine answered, and while the call is in flight the control says so
//     by being busy rather than by claiming a result.
//   · **"Screens and mail say *Stop this page*."** "Veto" is the internal
//     word and the name of the mechanism, and it is not printed here.
//
// **It writes through the one seam.** `publishing.veto` is the calendar's
// declared machine (`calendar/publishing.ts`), which is the only path from a
// click to §9's `transition()`. This screen holds no second copy of the
// rule, checks no ownership of its own — the Server Function does, keyed on
// `(id, site_id)` — and decides nothing about which states may be stopped.
//
// **A stop changes the screen**, and the Server Function revalidates `/app`
// once the machine confirms: the card leaves, the head falls back to the
// series' own line and the week strip loses its review day. Nothing here
// mutates a model in place, and nothing is set before the answer arrives.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { CircleCheck, CircleStop, CircleX } from "lucide-react";
import { stopPage } from "./stop-actions";
import { useWritable } from "../_shell/writable";
import type { StopWords } from "./words";

/** What the machine last said. `idle` is "nothing has been asked yet" and is
 *  not a result: the line stays empty until there is one. */
type Answer = "idle" | "stopped" | "refused";

export function StopThisPage(p: { draftId: string; words: StopWords }): React.JSX.Element | null {
  const [answer, setAnswer] = useState<Answer>("idle");
  const [pending, startTransition] = useTransition();
  if (!useWritable()) return null;

  const stop = (): void => {
    // The Server Function revalidates `/app` on a stop, so the screen that
    // comes back no longer holds this card. Nothing is set optimistically:
    // the line below is whatever the machine answered.
    startTransition(async () => {
      setAnswer((await stopPage(p.draftId).catch(() => false)) ? "stopped" : "refused");
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="overview-stop">
      <button
        type="button"
        className="btn btn-ghost text-warning min-h-11"
        onClick={stop}
        disabled={pending || answer === "stopped"}
        data-testid="overview-stop-action"
      >
        {pending ? (
          <span className="loading loading-spinner loading-xs" aria-hidden />
        ) : (
          <CircleStop size={20} strokeWidth={1.75} aria-hidden />
        )}
        {p.words["overview.waiting.stop"]}
      </button>
      {/* Always mounted so screen readers announce the answer when it arrives. */}
      <p
        role="status"
        className={`flex items-center gap-2 text-xs ${answer === "stopped" ? "text-success" : "text-error"}`}
        data-testid="overview-stop-answer"
      >
        {answer === "idle" ? null : answer === "stopped" ? (
          <CircleCheck size={16} strokeWidth={1.75} aria-hidden />
        ) : (
          <CircleX size={16} strokeWidth={1.75} aria-hidden />
        )}
        {answer === "idle"
          ? null
          : p.words[answer === "stopped" ? "overview.waiting.stopped" : "overview.waiting.stop-refused"]}
      </p>
    </div>
  );
}
