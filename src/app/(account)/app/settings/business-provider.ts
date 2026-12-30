// The one read Settings › Your business makes.
//
// The shape `./provider.ts` sets for the rest of Settings: resolve the
// signed-in account, then read live. The
// quotable passages are a second read, `readBusinessQuotable`, drawn in
// their own boundary.
//
// **A read of its own, not a member of `readSettings`.** Every one of the
// seven tabs calls `readSettings`, and this read is the expensive one — the
// site profile, the newest deep report's market section, the customer's
// corrections, and the grounding passages of every measured page. Folding
// it into the shared model would make Billing pay for it. `cache()` still
// makes it one read per request for the tab that does want it.
//
// **It reaches no language model.** The grounding passages are read from
// stored page text; the market reading is taken off the stored report blob.
// `MarketReading` is declared in `@/lib/site-profile/business/confirm`
// rather than imported from `@/lib/market/questions/profile` for exactly
// that reason — see that file's note, and the guard in
// `tests/app/overview/page.test.tsx` that the Overview was once broken by.
import { cache } from "react";
import { requireSetUpAccount } from "../_session/account";
import { confirmedProfile, quotableFacts } from "@/lib/site-profile/business/confirm";
import type { BusinessProfile, QuotableFact } from "@/lib/site-profile/business/types";
import { knowledgeBase } from "@/lib/site-profile/knowledge/merge";
import type { FounderAnswers, KnowledgeBase } from "@/lib/site-profile/knowledge/types";

export interface BusinessModel {
  readonly profile: BusinessProfile;
  /** Whether the customer has ever corrected anything. The screen's lead
   *  line differs: a first read is "learned from your site", and after an
   *  edit the same card is partly theirs. */
  readonly edited: boolean;
  /** SPEC §0: the knowledge base, the founder's answers in it. */
  readonly knowledge: KnowledgeBase;
  /** The five answers as stored, which the fields open on. */
  readonly answers: FounderAnswers;
}

export const readBusiness = cache(async function readBusiness(): Promise<BusinessModel> {
  const account = await requireSetUpAccount();

  const { readBusinessFacts } = await import("./business-store");
  const facts = await readBusinessFacts(account);
  const profile = confirmedProfile({
    profile: facts.profile,
    market: facts.market,
    edits: facts.edits,
  });
  return {
    profile,
    edited: facts.edited,
    knowledge: knowledgeBase({ stored: facts.knowledge, answers: facts.edits.answers, removed: facts.edits.removed.products }),
    answers: facts.edits.answers,
  };
});

/** The facts card's own read: every passage parsed off the measured pages,
 *  the slowest read on the tab, so nothing else on it waits for this one. */
export const readBusinessQuotable = cache(async function readBusinessQuotable(): Promise<readonly QuotableFact[]> {
  const account = await requireSetUpAccount();
  const { readQuotablePassages } = await import("./business-store");
  const { quotable, edits } = await readQuotablePassages(account);
  return quotableFacts({ facts: quotable, edits });
});
