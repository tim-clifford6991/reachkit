// SPEC §7 — the page screen's controls, projected from the page's state.
import { isEditableDraft } from "@/lib/publish/machine/table";
import type { CopyKey } from "@/lib/presentation/copy";
import { STOPPABLE } from "../../calendar/actions";
import type { PublishingCommand } from "../../calendar/publishing";
import type { State } from "../../calendar/stages";

/** A command is a write through the publishing seam; `edit` changes what this screen shows. */
export type DraftCommand = PublishingCommand;

export type DraftAction =
  | { key: DraftActionKey; kind: "command"; command: DraftCommand }
  | { key: DraftActionKey; kind: "edit" };

/** Every key an action can carry, so the screen's server parent reads exactly these. */
export const DRAFT_ACTION_KEYS = ["draft.action.edit", "draft.action.put-live", "publish.veto.ask.action"] as const satisfies readonly CopyKey[];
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
  if (STOPPABLE.includes(state)) {
    actions.push({ key: "publish.veto.ask.action", kind: "command", command: "stop" });
  }

  return actions;
}
