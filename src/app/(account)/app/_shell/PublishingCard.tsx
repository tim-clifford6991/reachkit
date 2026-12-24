// SPEC §4 and §7 — the publishing state, visible from every /app screen:
// whether publishing is on, and what happens next.
//
// REQ-040 c3: the next page, in the customer's zone, with its title. REQ-040
// c4: with none, one written line naming the cause that holds publishing back
// — resolved by `NO_PUBLISH_PRECEDENCE`, never by this renderer — or the one
// next event `nextEvent` picked: a page, a planned topic or the Monday check.
//
// A small daisyUI card. **No toggle**: SPEC §7 (2026-09-11) — "No Copilot, no
// mode picker, on no screen and in no mail." The switch this card used to
// draw wrote nothing and was a mode picker all the same.
import type React from "react";
import { ExternalLink } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { nextPublishStatement, type NextPublishOtherwise } from "@/lib/presentation/stopped";
import { NEXT_PUBLISH_OTHERWISE } from "./nopublish";
import { formatDateTime, formatShortDay } from "./format";
import { writtenLine } from "./written";
import type { PublishingState, ShellModel, Upcoming } from "./model";

/** The card's one statement, which the phone's top bar states too (SPEC §4,
 *  2026-10-08, issue 1339): one sentence, resolved in one place, and the next page's title where one is coming. */
export function publishingStatement(shell: ShellModel): { line: string; title: string | null } {
  const { publishing, timeZone } = shell;
  const stopped = publishing.next === null && publishing.because === "reachkit_stopped";
  // A held or stopped state carries no upcoming event, so it names no page.
  const upcoming = "upcoming" in publishing ? publishing.upcoming : null;
  // Pages nobody could read are said to be unread, never "the Monday check is next".
  if (upcoming === null && publishing.next === null && publishing.because === null) return { line: copy("chrome.error.part.line"), title: null };

  // Through `nextPublishStatement`, REQ-092 c7's one home: while ReachKit has
  // stopped its own work, the statement names the stop and ignores `otherwise`
  // (ADR-011 point 5).
  const { line } = nextPublishStatement({ stopped, otherwise: otherwiseOf(publishing, upcoming, timeZone) });
  return { line, title: upcoming === null || upcoming.kind === "monday-check" ? null : upcoming.kind === "topic" ? upcoming.topic : upcoming.title };
}

function otherwiseOf(publishing: PublishingState, upcoming: Upcoming | null, timeZone: string): NextPublishOtherwise {
  if ("because" in publishing && publishing.because !== null) {
    // A stop's line is chosen by `stopped`, which ignores this tag.
    return publishing.because === "reachkit_stopped" ? { tag: "paused" } : { tag: NEXT_PUBLISH_OTHERWISE[publishing.because] };
  }
  // The caller has already worded an unread list.
  if (upcoming === null) return { tag: "paused" };
  // A planned date is a site-local calendar day, so it is drawn at noon UTC in UTC and no zone can move it a day.
  const day = (on: string): string => formatShortDay(new Date(`${on}T12:00:00Z`), "UTC");
  if (upcoming.kind === "monday-check") return { tag: "monday-check", on: formatShortDay(upcoming.on, timeZone) };
  if (upcoming.kind === "topic") return { tag: "topic", on: day(upcoming.on) };
  if (upcoming.at !== null) return { tag: "scheduled", at: formatDateTime(upcoming.at, timeZone) };
  return { tag: upcoming.writing ? "writing" : "ready", on: day(upcoming.on) };
}

export function PublishingCard(p: { shell: ShellModel }): React.JSX.Element {
  const statement = publishingStatement(p.shell);
  // Before the first weekly pass the card states that it is waiting on the
  // deep pass. The arm is the shell's own `WeekCount` — the same fact the
  // domain block reads — so the two cannot disagree. An unwritten sentence
  // renders as nothing.
  const state =
    p.shell.weeks.kind === "counted"
      ? writtenLine("shell.publishing.state.autopilot")
      : writtenLine("shell.publishing.state.week-zero");

  return (
    <section className="card card-sm bg-base-200 min-w-0" data-testid="shell-publishing">
      <div className="card-body min-w-0 gap-1 px-3">
        {/* Board Main states the mode once, as "Publishing on"; an "Autopilot" eyebrow above it said it twice. */}
        {state === null ? null : (
          <p className="text-sm font-semibold" data-testid="shell-publishing-state">
            {state}
          </p>
        )}
        <p className="text-xs text-base-content/70" data-testid="shell-publishing-line">
          {statement.line}
        </p>
        {statement.title === null ? null : (
          <p className="text-sm font-semibold break-words" data-testid="shell-publishing-title">
            {statement.title}
          </p>
        )}
        {/* The customer's own pages, as a visitor sees them; drawn only once one is live there. */}
        {p.shell.blog === null ? null : (
          <a className="btn btn-sm btn-soft btn-primary mt-1 justify-start" href={p.shell.blog} target="_blank" rel="noreferrer noopener" data-testid="shell-blog-link">
            <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
            {copy("shell.shortcut.blog")}
            <span className="sr-only"> {copy("draft.live.new-tab")}</span>
          </a>
        )}
      </div>
    </section>
  );
}
