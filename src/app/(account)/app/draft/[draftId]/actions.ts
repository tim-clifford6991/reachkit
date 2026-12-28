// BUILD §4.6 — the draft view's controls, projected from the same table the
// calendar's day panel projects from.
//
// They are in the view so the reader never leaves it, and which of them is offered follows the same
// projection from `TRANSITIONS` as the calendar, so the two surfaces cannot offer different actions
// for one state. So this file reads §9's own transition table (`src/lib/publish/machine/table.ts`)
// and the calendar's own words for its edges (`STOP_COMMAND`) rather than restating them.
//
//   Put live   — on the one page that waits for its customer's press.
//   (no other Approve: autopilot only. The page
//                goes live on its own; the customer can edit or stop it.
//                `in_review → approved` is the system's edge.)
//   Edit       — `isEditableDraft`: text that can still be approved, or a
//                page the rules stopped before review (SPEC §7), whose passing save takes it into
//                review.
//   Veto/Skip  — the `→ skipped` edge, under the word §9 gives it at that
//                tail.
import { isEditableDraft } from "@/lib/publish/machine/table";
import type { CopyKey } from "@/lib/presentation/copy";
import { STOP_COMMAND } from "../../calendar/actions";
import type { PublishingCommand } from "../../calendar/publishing";
import type { State } from "../../calendar/stages";

/** A control the draft view offers. Two arms and no third: `command` is a
 *  write against the declared publishing seam, `edit` changes what this
 *  screen shows and writes nothing until the autosave runs. Neither
 *  carries a sentence — the `key` is read through `copy()` by whatever
 *  renders it. */
export type DraftCommand = PublishingCommand;

export type DraftAction =
  | { key: DraftActionKey; kind: "command"; command: DraftCommand }
  | { key: DraftActionKey; kind: "edit" };

/** Every key an action can carry, so the screen's server parent reads exactly these. */
export const DRAFT_ACTION_KEYS = ["draft.action.edit", "draft.action.veto", "draft.action.put-live", "calendar.action.skip"] as const satisfies readonly CopyKey[];
type DraftActionKey = (typeof DRAFT_ACTION_KEYS)[number];

/** The page as the projection reads it: its state, and whether it ever
 *  entered review — two pages can both read `needs_attention` and only one
 *  of them may be edited. */
export interface DraftStanding {
  state: State;
  enteredReview: boolean;
  /** It waits until its customer puts it live or edits it. */
  unseen: boolean;
}

export function isEditable(page: Omit<DraftStanding, "unseen">): boolean {
  return isEditableDraft(page.state, page.enteredReview);
}

export function draftActionsFor(page: DraftStanding): readonly DraftAction[] {
  const actions: DraftAction[] = [];
  const { state } = page;

  if (state === "needs_attention" && page.unseen) {
    actions.push({ key: "draft.action.put-live", kind: "command", command: "putLive" });
  }
  if (isEditable(page)) {
    actions.push({ key: "draft.action.edit", kind: "edit" });
  }
  const stop = STOP_COMMAND[state];
  if (stop === "veto") {
    actions.push({ key: "draft.action.veto", kind: "command", command: "veto" });
  } else if (stop === "skip" && state === "needs_attention") {
    // A planned page has no draft to open; Skip on this screen is the stopped page's (Skip rests
    // its topic for 28 days).
    actions.push({ key: "calendar.action.skip", kind: "command", command: "skip" });
  }

  return actions;
}
