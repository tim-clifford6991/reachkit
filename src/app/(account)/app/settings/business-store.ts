// The passages a brief may quote, read for the screen that offers a switch for each.
import type { AppAccount } from "../_session/account";
import type { BusinessEdits } from "@/lib/site-profile/business/types";

/**
 * The passages a brief may quote, in the order a brief meets them, with the
 * customer's refusals beside them. Its own read because it parses every
 * measured page and is the slow one: the rest of the tab never waits on it.
 *
 * `readAllFacts`, the base read, and this is the one surface in the product that wants it. Every
 * path that *writes* a page goes through `readAllowedFacts`, which subtracts the customer's
 * refusals; this screen offers the switch, so it has to see a refused passage in order to offer it
 * back. No target search is passed: this screen is about the business, not one page.
 */
export async function readQuotablePassages(account: Pick<AppAccount, "siteId">): Promise<{
  readonly quotable: readonly { readonly passage: string; readonly url: string }[];
  readonly edits: BusinessEdits;
}> {
  const [{ readAllFacts }, { readBusinessEdits }] = await Promise.all([
    import("@/lib/generate/pipeline/grounding"),
    import("@/lib/site-profile/business/edits"),
  ]);
  const [facts, edits] = await Promise.all([readAllFacts({ siteId: account.siteId, latest: true }), readBusinessEdits(account.siteId)]);
  return { quotable: facts.map((sourced) => ({ passage: sourced.fact.passage, url: sourced.fact.url })), edits };
}
