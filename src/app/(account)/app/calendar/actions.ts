// SPEC §7 — the controls a day earns from its page's state.
import { waitsOnDestination } from "@/lib/publish/record/needs-you";
import type { CopyKey } from "@/lib/presentation/copy";
import type { DayCell } from "./month";
import type { State } from "./stages";

/** The states the customer may stop a page in, each with §9's `→ skipped` edge open. */
export const STOPPABLE: readonly State[] = ["in_review", "needs_attention"];

/** Every key an action can carry, so the screen's server parent reads exactly these. */
export const ACTION_KEYS = [
  "calendar.action.read-full-page", "calendar.action.read-page", "calendar.action.view-live-page",
  "calendar.action.check-destination", "publish.veto.ask.action",
] as const satisfies readonly CopyKey[];
type ActionKey = (typeof ACTION_KEYS)[number];

/** A link goes somewhere; a stop writes against the draft it carries. */
export type DayAction = { key: ActionKey; kind: "link"; href: string } | { key: ActionKey; kind: "stop"; draftId: string };

/** The draft view, `/app/draft/{id}`. */
export function draftHref(draftId: string): string {
  return `/app/draft/${draftId}`;
}

/**
 * The actions a day earns, projected from its page's state.
 *
 * An empty day's projection is empty **by construction** — there is no page to read a state from,
 * so there is no filter to forget (an empty day "offers no action that would publish or approve a
 * page").
 */
export function actionsFor(cell: DayCell): readonly DayAction[] {
  const page = cell.page;
  if (page === null) return [];

  const actions: DayAction[] = [];

  // A page that has been written can always be read, whatever its stage; one being written has no text yet.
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

  // needs-you → the act that matches the cause. A page waiting on delivery points at where the
  // destination is fixed. A page the rules or a step stopped does not: the panel states the cause.
  if (waitsOnDestination(page.needsYou)) {
    actions.push({ key: "calendar.action.check-destination", kind: "link", href: "/app/settings/pages#publishing" });
  }

  if (page.draftId !== null && STOPPABLE.includes(page.state)) actions.push({ key: "publish.veto.ask.action", kind: "stop", draftId: page.draftId });

  return actions;
}

