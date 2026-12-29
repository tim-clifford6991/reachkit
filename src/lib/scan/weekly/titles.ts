// SPEC §6 *Every topic is an angle*: every page a committed week holds has a title. A new page the fit call gave no
// angle (a fit of 2, a top-up, a row held from an earlier pass), or whose stored title fails today's checks, is asked in one batched call on the fit call's tier,
// in a context of its own from the week's one sum, `CAPS.WEEK_C`, beside the titles the
// commit's research already read for each search, at 0¢. A search
// whose every angle fails is asked once more with its failed gates named, then keeps its angle with the fewest faults once
// repaired, else its stored title, else its own words in Title Case: a title gate ranks and never leaves a row untitled.
// A row is asked once a pass, passing or not; a call that does not answer leaves its rows, named, to the site's next daily run.
import { z } from "zod";
import { withCostContext, type CostContext } from "@/lib/costs";
import { RESEARCH } from "@/lib/config/constants";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { llm } from "@/lib/llm";
import { siteLocale } from "@/lib/locale/site";
import { researchSerps } from "@/lib/generate/pipeline/research";
import type { Language, Locale } from "@/lib/locale/locales";
import { ANGLE_ASK, ANGLE_SCHEMA, angleGates, casedTitle, claimsNothing, pickAngle, repairedAngle, UNSUPPORTED, type AngleContext, type ProposedAngle } from "@/lib/market/questions/angle";
import { brandOf } from "@/lib/market/questions/select";
import { queryKey, topTenRowsOf } from "@/lib/opportunities/cluster";
import { readOpportunity, type OpportunityRow } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import type { Evidence, PageAudience } from "@/lib/opportunities/types";
import { readScanReport, type StoredReport } from "@/lib/scan/report";
import { cachedSerp } from "@/lib/vendors/dataforseo/serp";

const SCHEMA = z.strictObject({
  titles: z.array(
    z.strictObject({
      i: z.number().int(),
      angles: z.array(ANGLE_SCHEMA),
      look: z.array(z.string()).default([]),
      audience: z.strictObject({ who: z.string(), differs: z.array(z.string()) }).nullable().default(null),
    })
  ),
});

const taskIn = (language: Language): string => [`Each of \`searches\` is a page this business will write this week. For each, give \`angles\`: ${ANGLE_ASK.pages}`, ANGLE_ASK.title(language), "A search with `news` is a page on that event: its title leads with `news.event` and a figure `news.claims` state, then the reader's outcome (\"{Event} Cut {What} {Figure}: How to …\"), and never this business's product, cadence or method.", "Give each search `look`: three Google searches, in this site's language and country (`locale`, else US English), each for the page that owns one fact this page will state on its own subject, the guide or documentation of the platform or maker the subject depends on, the original study or data behind a figure, a public body's or trade body's advice. Word it as the person that page is written for would type it today: the owner's name, then in plain words what they want to do or know about the subject, with no program, feature or document name that may have changed, and never as an article that sells on the subject; for a page that compares named products, a fact from or about one of them; for a page on how to do something, one thing the reader does, sets or measures on the way, or what to do when it fails, from whoever makes the thing or sets the rule.", "Give each search `audience`: null, or, where the search itself names a group of buyers, `who`, that group in the search's own words, and `differs`, two to four points of at most fifteen words, each on what that group must do, pay, choose or watch for on this subject that other buyers need not: a duty the law puts on them, another order size or time, another risk. A point that stays true with another group's name in its place is not one, and where you cannot name two real ones `audience` is null. Never give a group the search does not name."].join(" ");
const retryIn = (language: Language): string => [
  taskIn(language),
  "Each search's `rejected` angles failed the `gates` named: term, it does not lead with the search's main noun phrase; banned, a hype word, a trope or a word said twice; year, it carries a year; claim, a clause about this business after the search's words, with or without a break, what it sells or promises, or a buyer the site does not state; promise_figure, a price leading a page not about price, or a news page's title without its event and a figure its claims state; pattern, the pattern does not fit the search; names, it names what no source writes; rival, it names a rival the search does not; restates, it adds nothing to the search; ask, it drops a word the search asks for, or the question it asks; list, the search asks for the best or top of a thing and the title is not that list; fact, its passage was not shown. Give new angles that pass them.",
].join(" ");

/** Titles the new pages of the site's committed week that have no title, or one that fails today's title checks,
 *  from `scanId`'s report (else its latest paid pass's); how many it titled. Never throws. */
export async function titleWeek(siteId: string, scanId?: string): Promise<number> {
  try {
    const store = opportunityStore();
    // A new page's stored title is read again in `angleTitles`: a title planned by older rules would be published as it stands.
    // One a page of the site now covers is never written, so no title is bought for it.
    const rows = (await store.plannedRows(siteId)).filter((row) => row.status === "open" && row.unready_reason !== "destination_cannot_address" && (row.family === "write" || row.family === "earn"));
    if (rows.length === 0) return 0;
    const at = scanId ?? (await latestPass(siteId));
    const report = at === null ? null : await readScanReport(at);
    if (at === null || report === null) return 0;
    const spend = { scanId: at, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" } as const;
    const { titled, unreached, fallback } = await withCostContext(spend, (c) => angleTitles(c, siteId, rows, report, at));
    console.log(JSON.stringify({ event: "week_titled", siteId, untitled: rows.length, titled, unreached, fallback }));
    return titled;
  } catch (error) {
    console.warn(JSON.stringify({ event: "week_titles_failed", siteId, detail: String(error).slice(0, 200) }));
    return 0;
  }
}

/** One call for the week's new pages untitled or titled by older rules (`staleTitle`), and one more for the searches it
 *  kept no angle for; each keeps the angle `pickAngle` keeps, stored as the fit call's is, else a repaired one, else its
 *  search in Title Case. */
async function angleTitles(c: CostContext, siteId: string, rows: readonly OpportunityRow[], report: StoredReport, pass: string): Promise<{ titled: number; unreached: string[]; fallback: string[] }> {
  const store = opportunityStore();
  const [{ market, knowledge }, locale] = await Promise.all([store.marketFor(siteId), siteLocale(siteId)]);
  const profile = report.market.kind === "unmeasured" ? null : report.market.value.profile;
  if (market === null && profile === null) return { titled: 0, unreached: [], fallback: [] };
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
  // Asked already for this pass, a title that still fails waits for the next one.
  const askedFor = (row: OpportunityRow): boolean => (row.evidence as Evidence).titledFor === pass;
  const searches = all.filter((search) => !askedFor(search.row) && (staleTitle(search.row.title ?? "", context(search)) || unlooked(search.row)));
  if (searches.length === 0) return { titled: 0, unreached: [], fallback: [] };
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
  const kept = new Map<number, NonNullable<ReturnType<typeof pickAngle>>>(), looks = new Map<number, string[]>(), audiences = new Map<number, PageAudience | null>();
  const take = (answer: Awaited<ReturnType<typeof ask>>): void => {
    if (answer.kind === "unmeasured") return;
    for (const { i, angles, look, audience } of answer.value.titles) {
      const search = searches[i];
      if (!audiences.has(i)) audiences.set(i, audienceOf(audience));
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
  const first = await ask(taskIn(locale.language), searches.map(shown));
  if (first.kind === "unmeasured") return { titled: 0, unreached: searches.map((search) => search.query), fallback: [] };
  take(first);
  const rejected = rejectedAfter("first");
  if (rejected.length > 0) {
    const asked = new Map([...proposed].map(([i, angles]) => [i, angles.length]));
    take(await ask(retryIn(locale.language), rejected));
    rejectedAfter("again", asked);
  }
  let titled = 0;
  // The searches no usable angle was given for: a stored title that still fails a check, or the search's own words.
  const fallback: string[] = [];
  for (const [i, search] of searches.entries()) {
    const read = readOpportunity(search.row).evidence;
    if (search.query.trim() === "" || (read.family !== "write" && read.family !== "earn")) continue;
    const evidence = { ...read, titledFor: pass, lookFor: looks.get(i) ?? read.lookFor ?? [], audience: audiences.has(i) ? audiences.get(i)! : (read.audience ?? null) };
    const stored = (search.row.title ?? "").trim();
    // A stored claim is challenged by the best angle that neither claims nor restates its search, wherever the model ranked it.
    const unclaimed = storedFaults(stored, context(search)).includes("claim") ? repairedAngle((proposed.get(i) ?? []).filter((each) => claimsNothing(angleGates(each, context(search)))), context(search)) : null;
    const angle = unclaimed ?? kept.get(i) ?? repairedAngle(proposed.get(i) ?? [], context(search));
    if (keepsStored(stored, angle, context(search))) {
      if (storedFaults(stored, context(search)).length > 0) fallback.push(search.query);
      await store.setEvidence(search.row.id, evidence, casedTitle(stored, context(search)));
      titled += 1;
      continue;
    }
    if (angle === null) fallback.push(search.query);
    const title = angle?.title ?? casedTitle(search.query, context(search), (proposed.get(i) ?? []).map((each) => each.promise));
    await store.setEvidence(search.row.id, angle === null ? evidence : { ...evidence, angle: { pattern: angle.pattern, promise: angle.promise, gap: angle.gap } }, title);
    titled += 1;
  }
  return { titled, unreached: searches.filter((_, i) => !proposed.has(i)).map((search) => search.query), fallback };
}

/** An audience with fewer than two points of its own is none: its page would only swap the group's name. */
function audienceOf(given: PageAudience | null): PageAudience | null {
  const who = given?.who.trim() ?? "", differs = (given?.differs ?? []).map((point) => point.trim()).filter(Boolean).slice(0, 4);
  return who === "" || differs.length < 2 ? null : { who, differs };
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
