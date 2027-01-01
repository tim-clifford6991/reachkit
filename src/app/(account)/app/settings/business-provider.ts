// The one read of the business Your Business and Settings › Market make; the quotable passages are a second one, drawn in
// their own boundary. Not a member of `readSettings`: it is the expensive read, and the other tabs would pay for it.
import { cache } from "react";
import { requireSetUpAccount } from "../_session/account";
import { confirmedProfile, quotableFacts } from "@/lib/site-profile/business/confirm";
import type { QuotableFact } from "@/lib/site-profile/business/types";
import { knowledgeOf } from "@/lib/site-profile/knowledge/merge";
import { savedRecord, type BusinessRecord } from "@/lib/site-profile/knowledge/lines";

export type BusinessModel = BusinessRecord;

export const readBusiness = cache(async function readBusiness(): Promise<BusinessModel> {
  const account = await requireSetUpAccount();

  const { readConfirmedBusiness } = await import("@/lib/site-profile/business/confirmed");
  const facts = await readConfirmedBusiness({ siteId: account.siteId, domain: account.domain });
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
