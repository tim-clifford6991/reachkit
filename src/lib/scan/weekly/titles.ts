// SPEC §6 *Every topic is an angle*: every page a committed week holds has a title. A new page the fit call gave no
// angle (a fit of 2, a top-up, a row held from an earlier pass), or whose stored title fails today's checks, is asked in one batched call on the fit call's tier,
// in a context of its own from the week's one sum, `CAPS.WEEK_C`, beside the titles the
// commit's research already read for each search, at 0¢; an update shows its live page's own title, at 0¢. A search
// whose every angle fails is asked once more with its failed gates named, then keeps its angle with the fewest faults once
// repaired, else its stored title, else its own words in Title Case: a title gate ranks and never leaves a row untitled.
// A call that does not answer leaves its rows, named, to the site's next daily run.
import { z } from "zod";
import { withCostContext, type CostContext } from "@/lib/costs";
import { RESEARCH } from "@/lib/config/constants";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { llm } from "@/lib/llm";
import { siteLocale } from "@/lib/locale/site";
import { researchSerps } from "@/lib/generate/pipeline/research";
import type { Locale } from "@/lib/locale/locales";
import { ANGLE_ASK, ANGLE_PATTERNS, angleGates, casedTitle, claimsNothing, pickAngle, repairedAngle, UNSUPPORTED, type AngleContext, type ProposedAngle } from "@/lib/market/questions/angle";
import { brandOf } from "@/lib/market/questions/select";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { queryKey, topTenRowsOf } from "@/lib/opportunities/cluster";
import { addressKey, ownLivePages } from "@/lib/opportunities/refresh";
import { opportunityStore, readOpportunity, type OpportunityRow } from "@/lib/opportunities/store";
import { readScanReport, type StoredReport } from "@/lib/scan/report";
import { cachedSerp } from "@/lib/vendors/dataforseo/serp";

const SCHEMA = z.strictObject({
  titles: z.array(
    z.strictObject({
      i: z.number().int(),
      angles: z.array(z.strictObject({ pattern: z.enum(ANGLE_PATTERNS), title: z.string(), promise: z.string(), fact: z.number().int().nullable() })),
      look: z.array(z.string()).default([]),
    })
  ),
});

const TASK = [`Each of \`searches\` is a page this business will write this week. For each, give \`angles\`: ${ANGLE_ASK.pages}`, ANGLE_ASK.title, "A search with `news` is a page on that event: its title leads with `news.event` and a figure `news.claims` state, then the reader's outcome (\"{Event} Cut {What} {Figure}: How to …\"), and never this business's product, cadence or method.", "Give each search `look`: at most three Google searches, in this site's language and country (`locale`, else US English), each for one fact the page needs backed (a figure, a rule, a date or a finding on its own subject), worded as a newspaper, an official body or a researcher would title the page that publishes it, never as a buyer comparing products, prices or opinions."].join(" ");
const RETRY = [
  TASK,
  "Each search's `rejected` angles failed the `gates` named: term, it does not lead with the search's main noun phrase; banned, a hype word, a trope or a word said twice; claim, a clause about this business after the search's words, with or without a break, what it sells or promises, or a buyer the site does not state; promise_figure, a price leading a page not about price, or a news page's title without its event and a figure its claims state; pattern, the pattern does not fit the search; names, it names what no source writes; rival, it names a rival the search does not; restates, it adds nothing to the search; ask, it drops a word the search asks for, or the question it asks; fact, its passage was not shown. Give new angles that pass them.",
].join(" ");

/** Titles the open rows of the site's committed week that have none, or a new page's that fails today's title checks,
 *  from `scanId`'s report (else its latest paid pass's); how many it titled. Never throws. */
export async function titleWeek(siteId: string, scanId?: string): Promise<number> {
  try {
    const store = opportunityStore();
    // A new page's stored title is read again in `angleTitles`: a title planned by older rules would be published as it stands.
    const rows = (await store.plannedRows(siteId)).filter((row) => row.status === "open" && ((row.title ?? "").trim() === "" || row.family === "write" || row.family === "earn"));
    if (rows.length === 0) return 0;
    const at = scanId ?? (await latestPass(siteId));
    const report = at === null ? null : await readScanReport(at);
    if (at === null || report === null) return 0;
    let titled = await liveTitles(siteId, report.domain, rows.filter((row) => row.family === "improve" && (row.title ?? "").trim() === ""));
    const pages = rows.filter((row) => row.family === "write" || row.family === "earn");
    const spend = { scanId: at, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" } as const;
    const asked = pages.length === 0 ? { titled: 0, unreached: [] } : await withCostContext(spend, (c) => angleTitles(c, siteId, pages, report));
    titled += asked.titled;
    console.log(JSON.stringify({ event: "week_titled", siteId, untitled: rows.length, titled, unreached: asked.unreached }));
    return titled;
  } catch (error) {
    console.warn(JSON.stringify({ event: "week_titles_failed", siteId, detail: String(error).slice(0, 200) }));
    return 0;
  }
}

/** An update's title is its live page's: ReachKit's own version, else the crawl's read of the site's page. 0¢. */
async function liveTitles(siteId: string, domain: string, rows: readonly OpportunityRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  const store = opportunityStore();
  const own = new Map((await ownLivePages(siteId)).map((page) => [addressKey(page.url), (page.title ?? "").trim()]));
  const crawled = new Map((await store.inventoryFor(domain)).map((page) => [canonicalUrl(page.url), (page.title || page.h1).trim()]));
  let titled = 0;
  for (const row of rows) {
    const title = own.get(addressKey(row.target_ref)) || crawled.get(canonicalUrl(row.target_ref)) || "";
    if (title === "") continue;
    await store.setEvidence(row.id, readOpportunity(row).evidence, title);
    titled += 1;
  }
  return titled;
}

/** One call for the week's new pages untitled or titled by older rules (`staleTitle`), and one more for the searches it
 *  kept no angle for; each keeps the angle `pickAngle` keeps, stored as the fit call's is, else a repaired one, else its
 *  search in Title Case. */
async function angleTitles(c: CostContext, siteId: string, rows: readonly OpportunityRow[], report: StoredReport): Promise<{ titled: number; unreached: string[] }> {
  const store = opportunityStore();
  const [{ market, knowledge }, locale] = await Promise.all([store.marketFor(siteId), siteLocale(siteId)]);
  const profile = report.market.kind === "unmeasured" ? null : report.market.value.profile;
  if (market === null && profile === null) return { titled: 0, unreached: [] };
  const ranked = topTenRowsOf(report);
  const all = await Promise.all(
    rows.map(async (row) => {
      const query = row.target_query ?? "";
      const stored = (ranked.get(queryKey(query))?.rows ?? []).map((top) => top.title);
      return { row, query, ranks: (stored.length > 0 ? stored : await researchTitles(siteId, locale, query)).slice(0, 5) };
    })
  );
  const rivals = market?.rivals.flatMap((rival) => [rival.name, rival.domain]) ?? [];
  const sources = [...(knowledge ?? []).map((passage) => passage.text), report.domain, ...rivals];
  // What the business sells and promises (its cadence, its scan), and the buyer it states: a title that names either unasked is an ad or a claim.
  const says = [profile?.offeringType ?? "", ...(profile?.offerings ?? []).map((line) => line.name), ...(market?.differentiators ?? []), ...(knowledge ?? []).filter((passage) => passage.about === "offering" || passage.about === "differentiator").map((passage) => passage.text)];
  const audience = [market?.buyer ?? profile?.audienceTerms.join(", ") ?? "", ...(knowledge ?? []).map((passage) => passage.text)];
  const offering = { brand: brandOf(report.domain), says, common: [market?.job ?? profile?.job ?? ""], audience };
  const context = (search: (typeof all)[number]): AngleContext => {
    const evidence = readOpportunity(search.row).evidence, hot = evidence.family === "write" ? evidence.hot : undefined;
    const news: Pick<AngleContext, "hot"> = hot?.reason?.event ? { hot: { event: hot.reason.names ?? hot.reason.event, claims: hot.claims.map((claim) => claim.quote) } } : {};
    return { search: search.query, sources: [...sources, ...(news.hot === undefined ? [] : [news.hot.event, ...news.hot.claims])], ranks: search.ranks, rivals, offering, language: locale.language, ...news, ...(knowledge == null ? {} : { passages: knowledge.length }) };
  };
  // A page with no searches for its sources is asked once, its title kept where it passes.
  const unlooked = (row: OpportunityRow): boolean => { const evidence = readOpportunity(row).evidence; return (evidence.family === "write" || evidence.family === "earn") && evidence.lookFor === undefined; };
  const searches = all.filter((search) => staleTitle(search.row.title ?? "", context(search)) || unlooked(search.row));
  if (searches.length === 0) return { titled: 0, unreached: [] };
  const ask = (task: string, list: readonly Record<string, unknown>[]) =>
    llm(c, {
      site: "topic-title",
      tier: "sonnet",
      locale,
      schema: SCHEMA,
      input: {
        task,
        product: { domain: report.domain, offering: profile?.offeringType ?? null, ...(knowledge == null ? {} : { knowledge: knowledge.map((passage, i) => ({ i, about: passage.about, text: passage.text })) }) },
        market:
          market === null
            ? { category: profile!.category, job: profile!.job, buyer: profile!.audienceTerms.join(", ") }
            : { buyer: market.buyer, job: market.job, category: market.category, synonyms: market.synonyms, differentiators: market.differentiators, rivals: market.rivals.map((rival) => rival.name || rival.domain) },
        searches: list,
      },
    });
  const shown = (search: (typeof searches)[number], i: number) => ({ i, search: search.query, ...(search.ranks.length === 0 ? {} : { ranks: search.ranks }), ...(context(search).hot === undefined ? {} : { news: context(search).hot }) });
  const proposed = new Map<number, ProposedAngle[]>();
  const kept = new Map<number, NonNullable<ReturnType<typeof pickAngle>>>(), looks = new Map<number, string[]>();
  const take = (answer: Awaited<ReturnType<typeof ask>>): void => {
    if (answer.kind === "unmeasured") return;
    for (const { i, angles, look } of answer.value.titles) {
      const search = searches[i];
      if (search !== undefined && !looks.has(i) && look.length > 0) looks.set(i, look.map((each) => each.trim()).filter(Boolean).slice(0, RESEARCH.looks));
      if (search === undefined || kept.has(i)) continue;
      proposed.set(i, [...(proposed.get(i) ?? []), ...angles]);
      const angle = pickAngle(angles, context(search));
      if (angle !== null && angle.faults.length === 0) kept.set(i, angle);
    }
  };
  // Each ask's rejections are logged, so a search left to its fallback says why.
  const rejectedAfter = (round: "first" | "again", asked: ReadonlyMap<number, number> = new Map()) => {
    const rejected = searches.flatMap((search, i) => (kept.has(i) || !staleTitle(search.row.title ?? "", context(search)) ? [] : [{ ...shown(search, i), rejected: (proposed.get(i) ?? []).slice(asked.get(i) ?? 0).map((angle) => ({ title: angle.title, pattern: angle.pattern, gates: angleGates(angle, context(search)) })) }]));
    for (const each of rejected) console.log(JSON.stringify({ event: "week_title_rejected", siteId, round, search: each.search, angles: each.rejected.map(({ title, pattern, gates }) => ({ title, pattern, gates })) }));
    return rejected;
  };
  const first = await ask(TASK, searches.map(shown));
  if (first.kind === "unmeasured") return { titled: 0, unreached: searches.map((search) => search.query) };
  take(first);
  const rejected = rejectedAfter("first");
  if (rejected.length > 0) {
    const asked = new Map([...proposed].map(([i, angles]) => [i, angles.length]));
    take(await ask(RETRY, rejected));
    rejectedAfter("again", asked);
  }
  let titled = 0;
  for (const [i, search] of searches.entries()) {
    const read = readOpportunity(search.row).evidence;
    if (search.query.trim() === "" || (read.family !== "write" && read.family !== "earn")) continue;
    const evidence = { ...read, lookFor: looks.get(i) ?? read.lookFor ?? [] };
    const stored = (search.row.title ?? "").trim();
    // A stored claim is challenged by the best angle that neither claims nor restates its search, wherever the model ranked it.
    const unclaimed = storedFaults(stored, context(search)).includes("claim") ? repairedAngle((proposed.get(i) ?? []).filter((each) => claimsNothing(angleGates(each, context(search)))), context(search)) : null;
    const angle = unclaimed ?? kept.get(i) ?? repairedAngle(proposed.get(i) ?? [], context(search));
    if (keepsStored(stored, angle, context(search))) {
      await store.setEvidence(search.row.id, evidence, casedTitle(stored, context(search)));
      titled += 1;
      continue;
    }
    if (angle === null) console.log(JSON.stringify({ event: "week_title_fallback", siteId, search: search.query, reason: (proposed.get(i) ?? []).length === 0 ? "none" : "unsupported" }));
    const title = angle?.title ?? casedTitle(search.query, context(search), (proposed.get(i) ?? []).map((each) => each.promise));
    await store.setEvidence(search.row.id, angle === null ? evidence : { ...evidence, angle: { pattern: angle.pattern, promise: angle.promise, gap: angle.gap } }, title);
    titled += 1;
  }
  return { titled, unreached: searches.filter((_, i) => !proposed.has(i)).map((search) => search.query) };
}

/** What a stored title fails of the gates an angle is ranked by. */
const storedFaults = (title: string, a: AngleContext): string[] => (title === "" ? ["empty"] : angleGates({ pattern: "P2", title, promise: "", fact: null }, a));

/** A stored title gives way only to an angle with fewer faults, or as many where it drops a news page's figure and the angle does not, or any
 *  where it sells the business and the angle neither does nor restates its search; never to the fallback. A stored title that restates its search, or names what no source holds, always does. */
function keepsStored(stored: string, angle: ReturnType<typeof pickAngle>, a: AngleContext): boolean {
  const held = storedFaults(stored, a);
  if (stored === "" || held.some((gate) => gate === "restates" || UNSUPPORTED.includes(gate))) return angle === null && stored !== "";
  if (held.includes("claim") && angle !== null && claimsNothing(angle.faults)) return false;
  const worse = held.includes("promise_figure") && !angle?.faults.includes("promise_figure");
  return angle === null || angle.faults.length > held.length || (angle.faults.length === held.length && !worse);
}

/** A stored title to ask again: none, one that fails a gate (its search restated, the fallback, among them; a word the
 *  search asks for dropped), or is not its own Title Case with each name in its sources' casing. */
export function staleTitle(stored: string, a: AngleContext): boolean {
  const title = stored.trim();
  return storedFaults(title, a).length > 0 || title !== casedTitle(title, a);
}

/** The titles of the search's top results as the commit's research read them, at 0¢; none where none is held. */
async function researchTitles(siteId: string, locale: Locale, query: string): Promise<string[]> {
  if (query.trim() === "") return [];
  return (await cachedSerp(researchSerps({ siteId, locale, target: query }, 0)[0]!, DRAFT_POLICY_VERSION).catch(() => null))?.organic.map((top) => top.title) ?? [];
}

/** The site's latest paid pass, whose report the titles read and whose row their spend is ledgered on. */
async function latestPass(siteId: string): Promise<string | null> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin().from("scans").select("id").eq("site_id", siteId).in("tier", ["deep", "weekly"]).in("status", ["done", "degraded"]).order("created_at", { ascending: false }).limit(1);
  if (error) throw new Error(`latestPass: ${error.message}`);
  return data?.[0]?.id ?? null;
}
