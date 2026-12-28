// SPEC §7 — "Edits save with no save button", and the seam behind it.
//
// The editor saves when the founder pauses or leaves, and where two sessions
// edit one draft the most recently saved version is the draft (last write
// wins — no merge, no conflict prompt, no version list). The write is
// `saveDraft` (`./save-actions.ts`), which stores the title, the body, the
// meta description and the buyer questions and re-runs the hard rules and the claim check on
// the edited text (`@/lib/generate/edit`).
//
// **A refused or failed save is not a dead end.** Every refusal is retryable and none discards the
// buffer: the editor keeps the text, shows the unsaved indicator and saves again on the next
// change. A save that threw (the network, the server) answers `store_unavailable` rather than
// rejecting, so the screen has one shape to read.
import type { ClaimState } from "./model";
import type { RecordedChecks } from "@/lib/generate/rules/types";
import type { CopyKey } from "@/lib/presentation/copy";
import type { FaqEntry } from "@/lib/publish/render/faq";
import type { LiveEditOutcome } from "@/lib/generate/edit-live";
import { saveDraft, saveLiveEdit } from "./save-actions";

/** The one text write this screen can ask for. Every field is whole, never
 *  a patch: last write wins is stated by sending the whole text, and a diff
 *  would be a merge by another name. */
export interface SaveBody {
  draftId: string;
  title: string;
  bodyMd: string;
  description: string;
  /** The page's buyer questions; an entry missing a half is kept here and left out of the page. */
  faq: readonly FaqEntry[];
}

/**
 * What a save answers. The refusals are the three a store can give, and
 * every one of them is **retryable** — none is a redirect and none
 * discards the buffer:
 *
 *  - `not_editable` — the draft has left review and its text is fixed. A page the rules stopped
 *    before review is still editable.
 *  - `too_large` — the text is past what a draft may hold; refused rather
 *    than truncated, because truncating is losing the customer's words.
 *  - `store_unavailable` — the store could not be reached.
 *
 * A saved text carries what the re-check found: the claim badge's state,
 * the rules the rail may draw as passed, and whether a rule held the page.
 */
export type SaveResult =
  | ({
      ok: true;
      savedAt: Date;
      /** The save took a stopped page into review. */
      entered: boolean;
    } & SavedCheck)
  | { ok: false; refused: "not_editable" | "too_large" | "store_unavailable" };

/** What a save's check found. */
export interface SavedCheck {
  claim: ClaimState;
  recordedChecks: RecordedChecks;
  rulesFailed: boolean;
  /** Its rules and its claims both passed. */
  passed: boolean;
}

type LiveSave = Extract<LiveEditOutcome, { changed: true }>;
/** A live page's save, its check as every other save answers it. */
export type LiveSaveResult = Exclude<LiveEditOutcome, LiveSave> | (Omit<LiveSave, "saved"> & { check: SavedCheck | null });

export interface DraftStore {
  save(body: SaveBody): Promise<SaveResult>;
  /** A live page's edit (R19): `draftId` is the live version. */
  saveLive(body: SaveBody): Promise<LiveSaveResult | { ok: false; refused: "store_unavailable" }>;
}

/** Why a save did not land; each says its own sentence, and none discards the text. */
export type SaveRefusal = Extract<Awaited<ReturnType<DraftStore["save"] | DraftStore["saveLive"]>>, { ok: false }>["refused"];

export const REFUSED_COPY_KEY = Object.freeze({
  store_unavailable: "draft.unsaved",
  too_large: "draft.unsaved.too-long",
  not_editable: "draft.unsaved.closed",
  not_live: "draft.unsaved.closed",
  pending_version: "draft.unsaved.version",
} as const satisfies Record<SaveRefusal, CopyKey>);

/** The declared seam. One module-level constant; no caller constructs its own. */
export const draftStore: DraftStore = Object.freeze({
  async save(body: SaveBody): Promise<SaveResult> {
    try {
      return await saveDraft(body);
    } catch {
      return { ok: false, refused: "store_unavailable" };
    }
  },
  async saveLive(body: SaveBody) {
    try {
      return await saveLiveEdit(body);
    } catch {
      return { ok: false, refused: "store_unavailable" } as const;
    }
  },
});
