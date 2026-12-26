// The research step's claims call, on pages already read. Apart from the claims rules (`./claims.ts`), which many
// modules read, so that only what calls the model loads the model seam.
import { z } from "zod";
import { RESEARCH } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import { llm } from "@/lib/llm";
import type { Locale } from "@/lib/locale/locales";
import { recordOpsEvent } from "@/lib/ops/events";
import { admittedClaims, TERMS_RES } from "./claims";
import type { ReadPage } from "./read-page";
import type { MarketFact, Wanted } from "./research";
import { sameSite } from "./source-tier";

export const CLAIMS_SCHEMA = z.strictObject({
  claims: z.array(
    z.strictObject({
      page: z.number().int(),
      quote: z.string(),
      /** For a statistic, the year its data is from. */
      year: z.number().int().nullable(),
      /** What the claim states: the price of the page's own product, what that product does, or
       * neither. */
      about: z.enum(["price", "product", "other"]),
      /** The plan or tier the claim belongs to, as the page names it, or null where it is true of
       * every plan. */
      plan: z.string().nullable(),
      /** The domain of the one of `rivals` the claim is about, or null. */
      rival: z.string().nullable(),
      /** False where the page reports another party's figure. */ ownFinding: z.boolean(),
    })
  ),
  /** Each page's kind of source and whether it states something citable on `search`: recorded on its claims, ranking only. */ pages: z.array(z.strictObject({ page: z.number().int(), source: z.enum(["official", "publication", "study", "seller", "list", "other"]), onSubject: z.boolean() })),
});
/** A page that gets a task done is written from the task's own instructions, never from what is said about it. */
const HOW_TO_TASK =
  " The writer's reader does what `search` asks from the written page alone. From each page copy its instructions first: each action with the exact button, setting, amount, time, temperature or words the page gives; then what shows it worked; then each sign that it went wrong with the page's fix; then when to stop and who to ask. Copy a statistic or a definition only where a page gives none of these.";
/** The same call on pages that report a change: each claim also says when its event was, so no extra read dates it. */
const NEWS_SCHEMA = CLAIMS_SCHEMA.extend({ claims: z.array(CLAIMS_SCHEMA.shape.claims.element.extend({ eventOn: z.string().nullable() })) });
const NEWS_TASK =
  " Some of `pages` report a change or a study. From those copy first what was so before and what is so now, whom it covers and whom it leaves out, and each day or deadline it sets. " +
  "Give each claim's `eventOn`: the day, or the month and year, the change it states happened or takes effect, or the study it reports was run or first published, copied exactly as the page writes it; null where the page does not say. It is never the day an article about it was published or updated. The page on which a company or body announces its own change is `official`.";

const AROUND = 25;

/** The words around the first two places `text` speaks of each. */
function termsIn(text: string): string {
  const places = TERMS_RES.flatMap((said) => [...text.matchAll(new RegExp(said, "gi"))].slice(0, 2).map((match) => text.slice(0, match.index).split(" ").length - 1));
  const words = text.split(" ");
  const kept = new Set(places.flatMap((at) => Array.from({ length: 2 * AROUND }, (_, step) => at - AROUND + step)));
  return words.flatMap((word, at) => (kept.has(at) ? [kept.has(at - 1) || at === 0 ? word : `… ${word}`] : [])).join(" ");
}

export type SourceLabel = z.infer<typeof CLAIMS_SCHEMA>["pages"][number]["source"];

/** The claims call of the research step, on pages already read: a few pages a call, each claim kept
 * only where its page says it, at most `RESEARCH.calls` calls (SPEC §7: "two for research"), and a
 * call that times out or is cut off tried once more as two halves; `onLost` is called where a
 * page's claims were not read, with whether none were. Its own function so that stored page reads can be put through it again
 * without reading them. */
export async function readClaims(
  c: CostContext,
  pages: readonly (ReadPage & Wanted)[],
  a: { locale: Locale; search: string; rivals: readonly string[]; today: Date; siteId?: string; page?: string; calls?: number; howTo?: boolean; onLost?: (all: boolean) => void }
): Promise<MarketFact[]> {
  const facts: MarketFact[] = [];
  const calls = a.calls ?? RESEARCH.calls;
  const kept = pages.slice(0, RESEARCH.pagesPerCall * calls);
  // Few pages leave a call room to read further into each: what a platform's guide rules out often stands low on it.
  const further = kept.length > RESEARCH.fewPages * calls ? 0 : RESEARCH.readWordsFew - RESEARCH.readWords;
  const sells = (page: ReadPage & Wanted): boolean => page.product !== undefined || a.rivals.some((rival) => sameSite(hostOf(page.url), rival));
  const read = kept.map((page) => {
    if (page.rest === undefined) return page;
    const more = page.rest.split(" "), terms = sells(page) ? termsIn(more.slice(further).join(" ")) : "";
    return { ...page, text: [page.text, ...more.slice(0, further), ...(terms === "" ? [] : [terms])].join(" ") };
  });
  // Dealt in turn, so the first pages read, the top results, never all ride the one call that can time out.
  const batches = Array.from({ length: Math.min(calls, read.length) }, (_, call) => read.filter((_, at) => at % calls === call));
  const claimsOf = async (batch: readonly (ReadPage & Wanted)[]) => {
    if (c.capHit()) return { lost: batch, because: "cap" };
    const news = batch.some((page) => page.kind === "recent");
    // Its share of what one answer holds, so a full batch is not cut off and paid for twice.
    const most = Math.min(RESEARCH.claimsPerPage, Math.floor(RESEARCH.claimsPerCall / batch.length));
    const answer = await llm(c, {
      site: "generate.research",
      tier: "research",
      locale: a.locale,
      schema: news ? NEWS_SCHEMA : CLAIMS_SCHEMA,
      input: {
        task:
          "Copy out the claims a writer answering `search` could cite from these pages: prices and what " +
          "each plan includes, features, limits, statistics, dates, named findings, definitions, what a guide rules out or warns against. At most " +
          `${most} a page, each one or two sentences, at most ${RESEARCH.claimWords} words, copied exactly, character for ` +
          "character — never paraphrase, never join text from two places. On a pricing page copy each " +
          "plan's name with its price and what follows it on how much that buys, the cheapest paid plan first, in one claim. " +
          "From the pages of one of `rivals` choose first, each where the page states it, what a buyer weighs: that price and how much it buys (how many, how often, what is covered), what it does or covers, how to try it before paying, then refund, " +
          "cancelling or guarantee, and tax or fees added to the price. Copy a list's items, never only the line that introduces them. Skip menus, cookie notices, author biographies and calls to action. " +
          "For a statistic give the year its data is from; otherwise null. Give each claim's `plan`: the name " +
          "of the plan, tier or trial it belongs to, copied as the page writes it (\"Free trial\", \"Starter\", " +
          "\"Enterprise\"), or null only where it is true of every plan. On a pricing page a limit, an engine " +
          "list or an allowance listed under one plan belongs to that plan. Give each claim's `rival`: the " +
          "domain of the one of `rivals` it is about, or null. For each of `rivals` whose own site a page here is on, give at " +
          "least one claim from that page about it where the page states its price or what it does. Say what each claim is `about`: " +
          "`price` where it states what the product whose page it is on costs, how it is priced or what tax is added; `product` " +
          "where it says what that product does, includes or limits, or its trial, refund or cancelling terms; `other` for anything else — a customer " +
          "count, a slogan, a statistic about the market or about another company's product. Give each claim's `ownFinding`: false where the page reports a figure or finding another party published, true where it is the page's own. In `pages` give every page its `source`: `official` for a government, regulator, standards body, trade body or public institution's own page, and a platform's or maker's own documentation of how its system works (a search engine's guide, a manufacturer's manual), never its sales page; `publication` for an independent newspaper or magazine's reporting; " +
          "`study` for a dated study that states its own method and reports its own finding, whoever publishes it, and a marketplace's own data only where the page states the count its figure rests on; `seller` for a business writing about what it sells, a cost guide with no stated count, and any sponsored or partner post, which is its sponsor's word; `list` for a roundup or directory of products or businesses; `other` for anything else. Give each page `onSubject`: true where it states something a writer answering `search` could cite on what `search` asks, a compared option's own page included; false where it only covers the wider market." +
          (a.howTo === true ? HOW_TO_TASK : "") +
          (news ? NEWS_TASK : ""),
        search: a.search,
        rivals: a.rivals,
        today: a.today.toISOString().slice(0, 10),
        pages: batch.map((page, index) => ({ page: index + 1, url: page.url, text: page.text })),
      },
    });
    if (answer.kind === "unmeasured") return { lost: batch, because: answer.because ?? answer.reason };
    facts.push(...admittedClaims(answer.value.claims, batch, a.today, a.rivals, answer.value.pages));
    return { lost: [], because: "" };
  };
  // Together, batches and halves alike, so a retry adds one call's time and never two to the job's ceiling.
  const lostPages = await Promise.all(batches.map(async (batch) => {
    const first = await claimsOf(batch);
    const half = Math.ceil(batch.length / 2);
    const tried = (first.because === "timeout" || first.because === "cut_off") && batch.length > 1 ? await Promise.all([claimsOf(batch.slice(0, half)), claimsOf(batch.slice(half))]) : [first];
    const lost = tried.flatMap((each) => each.lost.map((page) => page.url));
    // A page whose claims were never read is counted by the daily check, never dropped unseen.
    if (lost.length > 0) void recordOpsEvent("research_claims_dropped", { page: a.page ?? a.search, lost }, tried.find((each) => each.lost.length > 0)!.because.slice(0, 40), a.siteId ?? null);
    return lost.length;
  }));
  const lost = lostPages.reduce((sum, count) => sum + count, 0);
  if (lost > 0) a.onLost?.(lost === read.length);
  return facts;
}
