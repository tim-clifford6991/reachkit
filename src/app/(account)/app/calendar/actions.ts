// BUILD §4.6 — "stage-appropriate actions (review → *Read the full page* +
// Move/Veto; live → *View live page*; needs-you → where to fix it; planned →
// Move/Skip)".
//
// **Move is not among them any more** (SPEC §7, 2026-09-20, #908, issue
// #913): it is not one of §9's edges, it never had an engine, and every
// press of it was refused. See the projection at the foot of this file.
//
// REQ-043 criterion 9: "every action it offers can be carried out in that
// page's current stage, and no action is offered that would be refused
// because of that stage." The way to keep that promise is to **project the
// actions from the transition table** rather than hand-listing them per
// stage — a hand-list is a second copy of the state machine, and the two
// drift the first time an edge changes.
//
// **The table is no longer on loan.** It was transcribed here while §9's
// machine did not exist (issue #45); #45 landed it at
// `src/lib/publish/machine/table.ts`, and this file now reads that one and
// declares none of its own. The projection below is unchanged — it reads
// the table and never the state names — but three of the fifteen edges
// were not in the transcription, and reconciling them changes what the
// panel offers (issue #130):
//
//  - `generating → skipped` is the system's: a page the writing cannot
//    finish ends in one move. It opens no control, since a page being
//    written has nothing on file for the customer to judge.
//  - `needs_attention → skipped` is in §9 (its c3 promise that no page is
//    left in a state it has no way out of) and was not in the copy. It is
//    the one edge that **adds** a control: a page in `needs_attention` now
//    offers Skip.
import { isTransition } from "@/lib/publish/machine/table";
import { waitsOnDestination } from "@/lib/publish/record/needs-you";
import type { CopyKey } from "@/lib/presentation/copy";
import type { DayCell } from "./month";
import type { StopCommand } from "./publishing";
import type { State } from "./stages";

/**
 * The word the one `→ skipped` edge is offered under, at each tail that
 * has it. §9 labels the edge out of `in_review` "veto"; §4.6 calls the same
 * edge out of a planned page "Skip". One edge, two promises, and the
 * customer is owed the word that matches what they are doing.
 *
 * `needs_attention` takes **Skip** and not a third word: the page never
 * went out — that is what `needs_attention` means — so stopping it is a
 * page taken off its date without publishing, which is exactly what §4.6
 * already calls Skip. Veto is reserved for its own promise, stopping a page
 * in review before its window closes.
 *
 * Total over the ten states so a new state cannot arrive without an answer:
 * an entry is non-null exactly where the `skipped` edge is the customer's.
 */
export const STOP_COMMAND: Readonly<Record<State, StopCommand | null>> = Object.freeze({
  planned: "skip",
  generating: null,
  in_review: "veto",
  approved: null,
  publishing: null,
  published: null,
  failed: null,
  needs_attention: "skip",
  skipped: null,
  unpublished: null,
});

/** Every key an action can carry, so the screen's server parent reads exactly these. */
export const ACTION_KEYS = [
  "calendar.action.read-full-page", "calendar.action.read-page", "calendar.action.view-live-page",
  "calendar.action.check-destination", "calendar.action.skip", "calendar.action.veto",
] as const satisfies readonly CopyKey[];
type ActionKey = (typeof ACTION_KEYS)[number];

const STOP_COPY_KEY: Record<StopCommand, ActionKey> = {
  skip: "calendar.action.skip",
  veto: "calendar.action.veto",
};

/** A control the panel offers. Two arms and no third: a link goes
 *  somewhere, a command writes something. Neither carries a sentence — the
 *  `key` is read through `copy()` by whatever renders it.
 *
 *  The command arm carries the draft it acts on rather than leaving the
 *  renderer to read one off the page: `PublishingInterface` writes against
 *  a draft's own row, and a planned date has no draft yet (§8 generates
 *  one on the morning it is due). Carrying it here is what makes "no
 *  control is offered that has nothing to act on" a shape instead of a
 *  check every renderer has to remember. */
/** The commands this panel can offer, which is every one of the seam's but
 *  `approve`: approving a page is a judgement made while reading it, and
 *  §4.6 gives it to the draft view alone. Narrowed here rather than left
 *  wide, so a renderer's answer map is total over what can actually
 *  arrive. */
export type DayCommand = StopCommand;

export type DayAction =
  | { key: ActionKey; kind: "link"; href: string }
  | { key: ActionKey; kind: "command"; command: DayCommand; draftId: string };

/** Issue #17's draft view — ARCHITECTURE's `/app/draft/{id}`. */
export function draftHref(draftId: string): string {
  return `/app/draft/${draftId}`;
}

/**
 * The actions a day earns, projected from its page's state.
 *
 * An empty day's projection is empty **by construction** — there is no page
 * to read a state from, so there is no filter to forget (REQ-043 c11: an
 * empty day "offers no action that would publish or approve a page").
 */
export function actionsFor(cell: DayCell): readonly DayAction[] {
  const page = cell.page;
  if (page === null) return [];

  const actions: DayAction[] = [];

  // **A page that has been written can always be read** (issue 882, owner
  // 2026-09-18: "there is no way to view the content before it is
  // published; this must always be possible").
  //
  // §4.6 gave the way in to `your_review` alone, and that was read as a
  // property of the stage rather than of the draft: a page resting in
  // needs-you, one queued to go out and one already live all have a body on
  // file and offered no way to it — the founder was asked to judge a page
  // they could not read. The condition is the draft, not the stage.
  //
  // `generating` keeps no way in, and that is the one honest absence: the
  // row exists and its text does not, so there is nothing to read. An empty
  // day keeps none either, by construction above.
  //
  // The stage that asks for a judgement keeps its own word — "Read the full
  // page" is the sentence §4.6 gives review — and every other stage states
  // plainly that this opens the page as written.
  if (page.draftId !== null && page.state !== "generating") {
    actions.push({
      key: page.stage === "your_review" ? "calendar.action.read-full-page" : "calendar.action.read-page",
      kind: "link",
      href: draftHref(page.draftId),
    });
  }

  // live → "View live page". Offered from the recorded address and only
  // where there is one: a page ReachKit has not delivered has no public
  // address to offer, and an address is never invented for it.
  if (page.stage === "live" && page.liveUrl !== null) {
    actions.push({ key: "calendar.action.view-live-page", kind: "link", href: page.liveUrl });
  }

  // needs-you → the act that matches the cause (issue 880). A page waiting on
  // delivery points at where the destination is fixed. A page the rules or a
  // step stopped does not: the panel states the cause.
  if (waitsOnDestination(page.needsYou)) {
    actions.push({ key: "calendar.action.check-destination", kind: "link", href: "/app/settings/pages#publishing" });
  }

  // The one `→ skipped` edge, under its own word. Offered exactly where
  // that edge is open — a page that can still be stopped is a page that
  // has not gone out — read off the table instead of restated.
  //
  // **Move is no longer offered beside it** (SPEC §7, 2026-09-20, #908,
  // issue #913). §4.6 drew Move at both of these tails, but moving a page
  // to another date is not one of §9's edges: it rewrites the schedule and
  // the veto deadline that hangs off it (#46's re-deadline rule), and no
  // engine does that, so every press of it was refused. DECISIONS
  // 2026-09-05 (#99) — "a control never appears to work before its engine
  // exists" — is the rule it was always held to, and the redesign spends
  // it: a control that cannot act is not drawn. It returns with its
  // engine, not before.
  //
  // A page with no draft yet offers no stop: the command writes against a
  // draft's own row, and a planned date has no draft until §8 generates
  // one on the morning it is due.
  const stop = STOP_COMMAND[page.state];
  const draftId = page.draftId;
  if (isTransition(page.state, "skipped") && stop !== null && draftId !== null) {
    actions.push({ key: STOP_COPY_KEY[stop], kind: "command", command: stop, draftId });
  }

  return actions;
}

