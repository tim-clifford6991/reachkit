// SPEC §5 — what the shell says about onboarding: the running pass's step, the founder's reason
// once a thin or failed pass has released them, or nothing. The state is `readOnboarding`'s; this
// writes the words.
//
// `FirstPageNotice` is the first pass on Overview and Calendar, step by step.
import type React from "react";
import { CircleAlert, CircleCheck, CirclePause } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { CategoryChoice } from "./CategoryChoice";
import { FirstPageSteps } from "./FirstPageSteps";
import { OnboardingPanel } from "./OnboardingPanel";
import { firstPageWords, passWords } from "./words";
import { firstPassOf, type OnboardingState, type StepsEnded } from "./onboarding";
import type { CategoryChoiceModel } from "./remeasure";
import { formatTime } from "@/lib/presentation/format";
import type { PassEnd } from "@/lib/scan/deep/pass-end";

export function OnboardingStatus(p: {
  state: OnboardingState;
  /** The broader categories a market too small is offered, where the notice is that one. */
  choice?: CategoryChoiceModel | null;
  /** A change saved for Monday's check, said in place of the notice's request. */
  saved?: string | null;
  /** The site's zone, for the times the panel states. */
  timeZone: string;
  /** The weekly clock's next date, already formatted, for a pass that ended early or released short. */
  due: string;
}): React.JSX.Element | null {
  if (p.state.kind === "none") return null;
  if (p.state.kind === "ended") return <PassEndLine end={p.state.end} timeZone={p.timeZone} due={p.due} />;

  if (p.state.kind === "notice") {
    // A notice that asks for a choice stands at every width, under the top bar below `lg` as the running line does, and stacks: beside the sentence the form is wider than the panel.
    const asks = p.choice !== undefined && p.choice !== null;
    return (
      <div
        role={asks ? undefined : "status"}
        className={`alert alert-warning flex-col items-start text-sm ${asks ? "mt-4 flex lg:mt-0" : "hidden lg:grid"}`}
        data-testid="shell-onboarding-notice"
      >
        {/* The live region is the sentence alone, so the form inside the notice is never announced as a status. */}
        <span role={asks ? "status" : undefined}>{p.saved ?? copy(p.state.key, { due: p.due })}</span>
        {p.choice === undefined || p.choice === null ? null : <MarketChoice choice={p.choice} />}
      </div>
    );
  }

  return (
    <OnboardingPanel
      heading={copy(p.state.remeasure ? "shell.pass.remeasure-head" : "setup.waiting.head")}
      stage={p.state.stage}
      since={p.state.since}
      timeZone={p.timeZone}
      words={passWords()}
    />
  );
}

/** The one line for each way a pass ends, with the alert tone and the icon that carry it. The icon
 * makes the state readable without colour. */
const END_LINE = {
  done: { key: "shell.pass.ended.done", tone: "alert-success", Icon: CircleCheck },
  degraded: { key: "shell.pass.ended.degraded", tone: "alert-warning", Icon: CirclePause },
  failed: { key: "shell.pass.ended.failed", tone: "alert-error", Icon: CircleAlert },
  site_unreadable: { key: "shell.pass.ended.site-unreadable", tone: "alert-error", Icon: CircleAlert },
  time_ceiling: { key: "shell.pass.ended.time-ceiling", tone: "alert-warning", Icon: CirclePause },
  spend_ceiling: { key: "shell.pass.ended.spend-ceiling", tone: "alert-warning", Icon: CirclePause },
} as const satisfies Record<string, { key: CopyKey; tone: string; Icon: typeof CircleCheck }>;

function endLineOf(end: PassEnd): (typeof END_LINE)[keyof typeof END_LINE] {
  if (end.outcome === "done" || end.outcome === "degraded") return END_LINE[end.outcome];
  if (end.reason === "site_unreadable" || end.reason === "time_ceiling" || end.reason === "spend_ceiling") {
    return END_LINE[end.reason];
  }
  return END_LINE.failed;
}

/** How the founder's newest pass ended — done, failed with its reason, or stopped with its cause —
 * for a while after it did, in the place the running steps stood. */
export function PassEndLine(p: { end: PassEnd; timeZone: string; due: string }): React.JSX.Element {
  const { key, tone, Icon } = endLineOf(p.end);
  return (
    <div
      role="status"
      className={`alert alert-soft ${tone} hidden items-start text-sm lg:grid`}
      data-testid="shell-pass-ended"
      data-outcome={p.end.outcome}
    >
      <Icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
      <span className="min-w-0 wrap-anywhere">{copy(key, { time: formatTime(new Date(p.end.at), p.timeZone), due: p.due })}</span>
    </div>
  );
}

/** SPEC §5 — the first page's steps: ticked until the page is written, then Completed until the customer closes them.
 * A later re-check writes no first page, so it draws none. */
export function FirstPageNotice(p: { state: OnboardingState; ended?: StepsEnded | null }): React.JSX.Element | null {
  const first = firstPassOf(p.state);
  const ended = p.ended ?? null;
  if (first === null && ended === null) return null;
  return <FirstPageSteps ended={first === null ? ended : null} stage={first?.stage ?? null} since={first?.since ?? null} words={firstPageWords()} />;
}

/** The choice a market too small offers — broader categories and the founder's own words, each
 * measuring the market again now. The words are written here; `CategoryChoice` only sends the
 * press. */
function MarketChoice(p: { choice: CategoryChoiceModel }): React.JSX.Element {
  return (
    <CategoryChoice
      suggestions={p.choice.suggestions}
      words={{
        suggested: copy("setup.remeasure.suggested"),
        own: copy("setup.remeasure.own"),
        submit: copy("setup.remeasure.submit"),
      }}
    />
  );
}

/** Overview's release notice — `overviewNotice`'s key, or nothing; `saved` is a change that waits for Monday. */
export function ReleaseNoticeLine(p: { noticeKey: CopyKey | null; saved: string | null; due: string }): React.JSX.Element | null {
  if (p.noticeKey === null) return null;
  return (
    <div role="status" className="alert alert-warning items-start text-sm" data-testid="overview-release-notice">
      {p.saved ?? copy(p.noticeKey, { due: p.due })}
    </div>
  );
}
