// SPEC §4 — *Stop This Page* on Overview. Nothing is set before the answer arrives: the line says what the engine answered,
// and the screen is read again on a stop, so the card leaves.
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

export function StopThisPage(p: { draftId: string; update: boolean; words: StopWords }): React.JSX.Element | null {
  const [answer, setAnswer] = useState<Answer>("idle");
  const [pending, startTransition] = useTransition();
  if (!useWritable()) return null;

  const stop = (): void => {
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
        {p.words["publish.veto.ask.action"]}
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
          : p.words[answer === "stopped" ? (p.update ? "draft.answer.veto.update" : "overview.waiting.stopped") : "overview.waiting.stop-refused"]}
      </p>
    </div>
  );
}
