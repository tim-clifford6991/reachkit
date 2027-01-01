// The one read of the business Your Business and Settings › Market make.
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
import type { QuotableFact } from "@/lib/site-profile/business/types";
import { knowledgeOf } from "@/lib/site-profile/knowledge/merge";
import { savedRecord, type BusinessRecord } from "@/lib/site-profile/knowledge/lines";

export type BusinessModel = BusinessRecord;

export const readBusiness = cache(async function readBusiness(): Promise<BusinessModel> {
  const account = await requireSetUpAccount();

  const { readBusinessFacts } = await import("./business-store");
  const facts = await readBusinessFacts(account);
  // What a pass concluded of it is not on its homepage, so it is not here.
  if (account.homepage !== undefined) return savedRecord(facts.edits);
  const profile = confirmedProfile({
    profile: facts.profile,
    market: facts.market,
    edits: facts.edits,
  });
  return {
    profile,
    knowledge: knowledgeOf(facts.knowledge, facts.edits, true),
    answers: facts.edits.answers,
    own: facts.edits.own,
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
