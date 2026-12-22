// A draft's `CAP_DRAFT` contexts. Its calls are ledgered against the scan that grounds the page, since `fetches.scan_id`
// is `not null`, with the roll-up off: the draft's cost is `drafts.cost_cents`, and on the scan it would overstate the scan.
import { withCostContext, type CostContext } from "@/lib/costs";
import { untypedFetches, type FetchesRow } from "@/lib/costs/ledger";
import { dbAdmin } from "@/lib/db";
import { CAPS, INFERENCE_MAX_OUTPUT_TOKENS, RESEARCH } from "@/lib/config/constants";
import { costCentsFor } from "@/lib/llm/tiers";
import { testSpend } from "./test-draft";

/** The generation this engine's cached reads are keyed against: bumping it ages out every generation cache entry at once. */
export const DRAFT_POLICY_VERSION = 1;

/** `draftId` where the draft already has a row: an edit, or a rewrite of the date's row. A new page names its row with `forDraft`. */
export function withDraftCost<T>(a: { scanId: string; draftId?: string }, body: (cost: CostContext) => Promise<T>): Promise<T> {
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", ...(a.draftId === undefined ? {} : { draftId: a.draftId }) }, body);
}

/** The day's one `CAP_DRAFT` context, opened at what the date's drafts ledgered. An attempt's first topic always has room
 *  for one page, as the date's cap paces a day and never ends it; a later one has what is left, `further` being the cents
 *  its earlier topics spent with no row to name. A test draft's opens at its own spend alone. */
export async function openDayCost<T>(a: { scanId: string; siteId: string; publishDate: string | null; further?: number | undefined }, body: (cost: CostContext) => Promise<T>): Promise<T> {
  const test = testSpend();
  const spent = test?.cents ?? (await daySpent(a.siteId, a.publishDate));
  const prior = spent === null ? CAPS.DRAFT_C : test !== undefined ? spent : a.further !== undefined ? spent + a.further : Math.min(spent, CAPS.DRAFT_C - DAY_PAGE_C);
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", priorCents: prior }, (cost) => (test === undefined ? body(cost) : body(cost).finally(() => void (test.cents += cost.spentCents() - prior))));
}

/** The `drafts.meta` key a stopped page keeps its date under once it gives it up, so its spend stays that date's. */
export const GAVE_UP = "gaveUpDate";

/** What the date's drafts ledgered, the ones stopped on it included; `null`, which buys nothing, where unread. */
async function daySpent(siteId: string, publishDate: string | null): Promise<number | null> {
  if (publishDate === null) return 0;
  const db = untypedFetches(dbAdmin());
  const on = (column: string) => db.from<{ id: string }>("drafts").select("id").eq("site_id", siteId).eq(column, publishDate);
  try {
    const drafts = await Promise.all([on("scheduled_for"), on(`meta->>${GAVE_UP}`)]);
    const ids = drafts.flatMap((read) => (read.data ?? []).map((row) => row.id));
    const spend = ids.length === 0 ? { data: [], error: null } : await db.from<Pick<FetchesRow, "cost_cents">>("fetches").select("cost_cents").in("draft_id", ids);
    const total = (spend.data ?? []).reduce((sum, row) => sum + Number(row.cost_cents), 0);
    if ([...drafts, spend].every((read) => read.error === null && read.data !== null) && Number.isFinite(total)) return total;
  } catch {
    // An unanswered read is an unread one.
  }
  console.warn(JSON.stringify({ event: "draft_spend_unread", siteId }));
  return null;
}

/** The least a page's write and its one fix reserve, then the whole page with its research and fit check: their output budgets on their tiers. */
export const WRITE_AND_FIX_CENTS = costCentsFor("writer", 0, INFERENCE_MAX_OUTPUT_TOKENS["generate.write"] + INFERENCE_MAX_OUTPUT_TOKENS["generate.fix"]);
export const DAY_PAGE_C = RESEARCH.calls * costCentsFor("research", 0, INFERENCE_MAX_OUTPUT_TOKENS["generate.research"]) + WRITE_AND_FIX_CENTS + costCentsFor("haiku", 0, INFERENCE_MAX_OUTPUT_TOKENS["generate.fit_check"]);

/** Whether the date can still pay for a page and its fix, so a further topic is never written unrepairable; unread, it cannot. */
export async function roomForTopic(siteId: string, publishDate: string, rowless: number): Promise<boolean> {
  return CAPS.DRAFT_C - rowless - ((await daySpent(siteId, publishDate)) ?? CAPS.DRAFT_C) >= WRITE_AND_FIX_CENTS;
}
