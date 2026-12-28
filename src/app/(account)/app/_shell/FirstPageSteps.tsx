// The first page's five steps on Overview: ticked one by one while the first pass runs, then kept as Completed until the
// customer closes them.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { Check, Circle, CircleCheck, Clock, Dot, PenLine, X } from "lucide-react";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import { DRAWN_ROWS, ROW_COPY_KEY } from "@/app/(account)/setup/_setup/stages";
import { usePassStage } from "@/app/(account)/setup/_setup/usePassStage";
import { closeFirstPageSteps } from "./first-page-actions";
import { useWritable } from "./writable";
import type { StepsEnded } from "./onboarding";
import type { FirstPageWords } from "./words";

/** Three shapes, so the state is not colour alone, and each carries its own word for a screen reader. */
const MARK = {
  done: { Icon: Check, tone: "text-success", key: "shell.pass-step.done" },
  now: { Icon: Circle, tone: "text-primary", key: "shell.pass-step.now" },
  next: { Icon: Dot, tone: "text-base-content/70", key: "shell.pass-step.next" },
} as const;

const LINE = { "first-page": "overview.first-day.mail", completed: "shell.onboarding.completed-line", unwritten: "shell.onboarding.unwritten-line" } as const;

/** The line where the first page here is the one after a free page on their own website. */
const NEXT = { next: "shell.onboarding.next-line", "next-unwritten": "shell.onboarding.next-unwritten-line" } as const;

const stateAt = (row: number, done: number): keyof typeof MARK => (row < done ? "done" : row === done ? "now" : "next");

// Not mounted where nothing may be written: neither the poll nor the close is answered there.
export function FirstPageSteps(p: Parameters<typeof Steps>[0]): React.JSX.Element | null {
  return useWritable() ? <Steps {...p} /> : null;
}

function Steps(p: {
  /** The running pass's stage; `null` once the steps ended. */
  stage: OnboardingStage | null;
  ended: StepsEnded | null;
  since: string | null;
  words: FirstPageWords;
}): React.JSX.Element | null {
  const pass = usePassStage(p.stage, p.since);
  const done = p.stage === null ? DRAWN_ROWS.length : pass.done;
  // What was drawn first stands still; only a step that moves since fades in.
  const [opened] = useState(done);
  const unwritten = p.stage === null && (p.ended === "unwritten" || p.ended === "next-unwritten"), completed = !unwritten && done === DRAWN_ROWS.length;
  const said = unwritten ? "unwritten" : completed ? "completed" : "first-page";
  const [answer, setAnswer] = useState<"closed" | "refused" | null>(null);
  const [pending, startTransition] = useTransition();
  if (answer === "closed") return null;

  const close = (): void =>
    startTransition(async () => {
      setAnswer((await closeFirstPageSteps().catch(() => false)) ? "closed" : "refused");
    });
  const Head = unwritten ? Clock : completed ? CircleCheck : PenLine;

  return (
    <section className="card card-border bg-base-100 min-w-0" data-testid="first-page-notice" data-completed={completed}>
      <div className="card-body min-w-0 gap-3">
        <div className="flex min-h-11 min-w-0 items-center justify-between gap-2">
          <h2 className="card-title min-w-0 text-base">
            <Head size={20} strokeWidth={1.75} className={`shrink-0 ${completed ? "text-success" : ""}`} aria-hidden />
            <span role="status" className="min-w-0 wrap-anywhere">
              {p.words[`shell.onboarding.${said}`]}
            </span>
          </h2>
          {completed || unwritten ? (
            <button type="button" className="btn btn-ghost btn-square size-11 shrink-0" aria-label={p.words["shell.onboarding.close"]} onClick={close} disabled={pending} data-testid="first-page-close">
              {pending ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <X size={20} strokeWidth={1.75} aria-hidden />}
            </button>
          ) : null}
        </div>
        <ul className="flex min-w-0 flex-col gap-1 empty:hidden" data-testid="pass-steps">
          {(unwritten ? [] : DRAWN_ROWS).map((row, i) => {
            const state = stateAt(i, done), { Icon, tone, key } = MARK[state];
            const moved = state === stateAt(i, opened) ? "" : "motion-safe:transition-opacity motion-safe:duration-250 motion-safe:starting:opacity-0";
            return (
              <li key={row} className="flex min-w-0 items-center gap-2 text-sm" data-testid={`pass-step-${row}`} data-state={state}>
                <Icon key={state} size={16} strokeWidth={1.75} className={`${tone} shrink-0 ${moved}`} aria-hidden />
                <span className={`min-w-0 wrap-anywhere ${state === "next" ? "text-base-content/70" : ""}`}>{p.words[ROW_COPY_KEY[row]]}</span>
                <span className="sr-only">{p.words[key]}</span>
              </li>
            );
          })}
        </ul>
        <p className="min-w-0 text-sm text-base-content/70 wrap-anywhere">
          {p.words[p.ended === "next" || p.ended === "next-unwritten" ? NEXT[p.ended] : LINE[said]]}
        </p>
        <p role="status" className="text-error text-sm empty:hidden">{answer === "refused" ? p.words["settings.answer.refused"] : null}</p>
      </div>
    </section>
  );
}
