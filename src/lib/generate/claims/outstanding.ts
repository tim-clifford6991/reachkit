// BUILD §8 hard rule 4: whether a page may go out under the customer's do-not-claim list as it stands now.
// Derived on read, never stored: a page last checked against an older list is matched again here, on its own words, at
// 0¢. So a list changed while a page was being written neither lets a listed claim out nor holds a clean page.
// The publishing engine's one hand-off gate asks this before every move into `publishing`.
import { readFaq } from "@/lib/publish/render/faq";
import { readRecordedVerdict } from "../record";
import { pageText } from "../rules/text";
import { generateStore, type DraftRow } from "../store";
import { claimCheck, type ClaimVerdict } from "./check";
import { listHash } from "./hash";

function storedText(draft: Pick<DraftRow, "title" | "body_md" | "meta">): string {
  const meta = (draft.meta ?? {}) as Record<string, unknown>;
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return pageText({ title: text(draft.title), heading: text(meta.heading), description: text(meta.description), markdown: text(draft.body_md), faq: readFaq(meta) });
}

/** A stored page's verdict against `list`: the recorded one where it was reached against this list, else its words
 *  matched now. `null` where no check was ever recorded, which is a page still being written or checked. */
export function claimNow(draft: Pick<DraftRow, "title" | "body_md" | "meta" | "claim_check">, list: readonly string[]): ClaimVerdict | null {
  const recorded = readRecordedVerdict(draft.claim_check);
  if (recorded === null || (recorded.state !== "unrun" && recorded.listHash === listHash(list))) return recorded;
  return claimCheck({ text: storedText(draft), list });
}

async function verdictOf(draftId: string): Promise<ClaimVerdict | null> {
  const store = generateStore();
  const draft = await store.draftById(draftId);
  const site = draft === null ? null : await store.siteFacts(draft.site_id);
  return draft === null || site === null ? null : claimNow(draft, site.doNotClaim);
}

/** True unless the page passes against the list in force. A page we cannot read is not one we may release. */
export async function claimRecheckOutstanding(draftId: string): Promise<boolean> {
  return (await verdictOf(draftId))?.state !== "passed";
}

/** The entry a held page matched, in the customer's own words; `null` where it matched none. */
export async function outstandingMatch(draftId: string): Promise<{ matchedEntry: string } | null> {
  const verdict = await verdictOf(draftId);
  return verdict?.state === "failed" ? { matchedEntry: verdict.matchedEntry } : null;
}
