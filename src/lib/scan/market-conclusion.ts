// Each paid pass re-checks the site's market and rivals and keeps them current, at two moments because the halves need different evidence:
// 1. The market, before anything is bought for it: the freshly crawled pages, the last report as a check, and the stability rule.
// 2. The rivals, once this pass's answers are in: who the AI answers name and who holds the top tens of the market just measured.
// A founder's override stands. Every failure leaves what is stored alone: a pass never loses its market because a model call did not come back.
import { ownOf, type Own } from "@/lib/host";
import { RIVAL_CANDIDATES } from "@/lib/config/constants";
import { localeOf, type Locale, type Place } from "@/lib/locale/locales";
import type { PlaceSignals, ServingArea, ServingEvidence } from "@/lib/locale/place";
import { siteLocale } from "@/lib/locale/site";
import type { CostContext } from "@/lib/costs";
import { evidenceDomains, type EvidencePage } from "@/lib/market/infer/evidence";
import type { BrandDemand, MarketConclusion, RivalConclusion } from "@/lib/market/infer/types";
import type { Measured } from "@/lib/measure/measured";
import type { Bounds } from "./ceilings";
import { marketEvidence } from "./market-evidence";
import type { StoredReport } from "./report";

function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

/** A site that holds none yet is not left without until its Monday by one call that did not come back: that call is asked once more
 *  while there is time for it (`inTime`, told why the first was lost). A call the cap refused, and an answer that the site names none, stand. */
async function askedFor<T>(holdsNone: boolean, inTime: (because?: string) => boolean, ask: () => Promise<Measured<T>>): Promise<Measured<T>> {
  const answer = await ask();
  return holdsNone && answer.kind === "unmeasured" && answer.reason !== "not_attempted" && answer.because !== "market_not_named" && inTime(answer.because) ? ask() : answer;
}

async function siteText(domain: string): Promise<{ products: readonly string[]; claims: readonly string[]; siteName: string | null }> {
  try {
    const { readSiteProfile } = await import("@/lib/site-profile");
    const profile = await readSiteProfile(domain);
    return { products: profile?.products ?? [], claims: profile?.claims ?? [], siteName: profile?.siteName ?? null };
  } catch {
    return { products: [], claims: [], siteName: null };
  }
}

/** The home page's title and first heading, as the crawl read them. */
export function headlineOf(pages: readonly (EvidencePage & { h1?: string })[]): string | null {
  const home = pages.find((p) => {
    try {
      return new URL(p.url).pathname === "/";
    } catch {
      return false;
    }
  });
  if (home === undefined) return null;
  const h1 = home.h1 ?? "";
  return h1 !== "" && !home.title.includes(h1) ? `${home.title} — ${h1}` : home.title || null;
}

/** What the first moment hands the pass: the market it measures, and
 *  whether the founder chose the rivals themselves. */
export interface PassMarket {
  category: string;
  synonyms: readonly string[];
  market: MarketConclusion;
  rivalsOverridden: boolean;
  /** The founder's own answer about who buys, where they gave one. */
  founderBuyer: string | null;
  /** The one place the business serves, as this pass settled it; `null` where it sells nationally or online. The pass measures there from here on. */
  place: Place | null;
}

/** Where the site serves, settled for this pass. The founder's answer stands; otherwise the first market call that read it decides, once,
 *  and a place read without the site's own evidence (no `because`) is decided again by the first pass that reads the site.
 *  A place not yet read on the search vendor's list is looked up there, free and once. Never throws: a failed lookup measures in the country and the next pass asks again. */
export async function settleArea(a: {
  siteId: string;
  area: ServingArea | undefined;
  /** What this pass's market call read; `undefined` where it made none. */
  read: Place | null | undefined;
  /** What on the site said it serves `read`. */
  because?: ServingEvidence;
  locale: Locale;
}): Promise<ServingArea | undefined> {
  const unproven = a.area !== undefined && a.area.by === "read" && a.area.place !== null && a.area.because === undefined;
  let area = a.area;
  if (a.read !== undefined && (area === undefined || unproven)) {
    const same = a.read !== null && area !== undefined && area.place !== null && area.place.name.toLowerCase() === a.read.name.toLowerCase();
    if (unproven) log("serving_area_decided_again", { siteId: a.siteId, was: a.area?.place?.name ?? null, is: a.read?.name ?? null, because: a.because ?? null });
    // The same place keeps the search vendor's name for it.
    area = same
      ? { ...area!, ...(a.because === undefined ? {} : { because: a.because }) }
      : { place: a.read, by: "read", ...(a.read === null || a.because === undefined ? {} : { because: a.because }) };
  }
  if (area === undefined || area.place === null || area.located === true) return area;
  // The conclusion's own region tells two cities of one name apart where
  // the founder gave none ("Portland").
  const place: Place =
    area.place.region === undefined &&
    a.read !== null &&
    a.read !== undefined &&
    a.read.region !== undefined &&
    a.read.name.toLowerCase() === area.place.name.toLowerCase()
      ? { ...area.place, region: a.read.region }
      : area.place;
  try {
    const { placeLocation } = await import("@/lib/vendors/dataforseo");
    const found = await placeLocation({ place, country: a.locale.country });
    if (found !== null) {
      area = {
        ...area,
        place: { name: place.name, ...(place.region === undefined ? {} : { region: place.region }), ...(found.location === null ? {} : { location: found.location }) },
        located: true,
      };
    }
    log("serving_area_located", { siteId: a.siteId, place: place.name, location: found === null ? "unread" : found.location });
  } catch (error) {
    log("serving_area_unlocated", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
  }
  return area;
}

function sameArea(a: ServingArea | undefined, b: ServingArea | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** A market concluded where none stood asks its own questions and scores the open topics again: the ones held were chosen for the market before it. */
async function startOver(siteId: string, at: Date): Promise<void> {
  const [{ restartPromptSet }, { opportunityStore }] = await Promise.all([import("@/lib/market/prompts/store"), import("@/lib/opportunities/store")]);
  await restartPromptSet(siteId, at);
  await opportunityStore().rejudgeOpen?.(siteId);
}

/**
 * The first moment: the market this pass measures, or `null` to measure
 * the category already stored (`sites.category`) — where no page was read
 * or no market was ever concluded.
 */
export async function concludeMarketForPass(a: {
  siteId: string;
  domain: string;
  scanId: string;
  cost: CostContext;
  pages: readonly (EvidencePage & { h1?: string; unread?: string })[];
  /** The listing in search the pass read its market from, where it did. */
  listing?: string;
  at: Date;
  /** What the home page's structured data states of its address. */
  stated?: PlaceSignals;
  /** The country and language the pass measures in. */
  measuredIn: Locale;
  /** The pass's own ceilings, read before a lost call is asked again. */
  stopNow: Bounds["stopNow"];
  /** The home page's profile named no category, so the market may be that the site names none. */
  unnamed?: boolean;
}): Promise<PassMarket | null> {
  const [{ readSiteMarket, writeSiteMarket }, { inferMarketFields }, { settleMarket }, { readSiteReport }] = await Promise.all([
    import("@/lib/market/infer/stored"), import("@/lib/market/infer/infer"), import("@/lib/market/infer/stability"), import("./report"),
  ]);
  const site = await readSiteMarket(a.siteId);
  if (site === null) return null;
  // The pages and searches in hand are of the address, country and language this pass measures, whatever the site's are by now; a site with no pair stored is compared as it stands.
  const { country, language } = localeOf(site.country, site.language) === null ? site : a.measuredIn;
  const read = { ...site, domain: a.domain, country, language };
  const stored = await siteLocale(a.siteId);
  // A page with none of the site's words is no evidence of its market; its
  // listing seeds a market the site lacks and never displaces one standing.
  const own = a.pages.filter((p) => p.unread === undefined);
  const pages = own.length > 0 || site.stored.current !== null || a.listing === undefined ? own : [{ url: `https://${a.domain}/`, title: "", text: a.listing }];
  // A market the founder named is concluded once under that name: its buyer, words and rivals hang on it. After that it stands, and only its terms are kept fresh.
  const founders = site.stored.categoryOverridden ? (site.category ?? "").trim() : "";
  const stands = founders !== "" && site.stored.current !== null;
  const text = await siteText(a.domain);
  if (stands || pages.length === 0) {
    if (a.pages.length > 0 && !stands) log("market_conclusion_unmeasured", { siteId: a.siteId, because: a.pages[0]!.unread });
    // No market is concluded here. A founder's place is still looked up,
    // and the next pass, which reads it stored, is made from that city.
    const area = await settleArea({ siteId: a.siteId, area: site.stored.area, read: undefined, locale: stored });
    const place = area?.place ?? null;
    const terms = { siteId: a.siteId, domain: a.domain, siteName: text.siteName, cost: a.cost, at: a.at, was: site.stored.area?.place ?? null };
    const locale: Locale = { country: stored.country, language: stored.language, ...(place === null ? {} : { place }) };
    const current = stands ? await withSearchTerms({ ...terms, market: site.stored.current, locale }) : site.stored.current;
    if (current !== site.stored.current || !sameArea(area, site.stored.area)) {
      if (!(await writeSiteMarket(a.siteId, { stored: { ...site.stored, current, ...(area === undefined ? {} : { area }) } }, read))) return null;
    }
    return stands ? passMarket(current, site.stored.rivalsOverridden, await founderBuyer(a.siteId), place) : null;
  }

  const before = await readSiteReport(a).catch(() => null);
  const evidence = marketEvidence({
    domain: a.domain,
    siteName: text.siteName,
    headline: headlineOf(pages),
    pages,
    products: text.products,
    claims: text.claims,
    report: before,
    ...(a.stated === undefined ? {} : { stated: a.stated }),
  });
  const fresh = await askedFor(site.stored.current === null, () => a.stopNow() === null, () => inferMarketFields(a.cost, evidence, stored, a.unnamed));
  if (fresh.kind === "unmeasured") {
    log("market_conclusion_unmeasured", { siteId: a.siteId, reason: fresh.reason });
    return passMarket(site.stored.current, site.stored.rivalsOverridden, await founderBuyer(a.siteId), site.stored.area?.place ?? null);
  }
  // Where it serves is settled before anything is read for the market.
  const area = await settleArea({
    siteId: a.siteId,
    area: site.stored.area,
    read: fresh.value.serves,
    ...(fresh.value.servesBecause === undefined ? {} : { because: fresh.value.servesBecause }),
    locale: stored,
  });
  const place = area?.place ?? null;
  const locale: Locale = { country: stored.country, language: stored.language, ...(place === null ? {} : { place }) };

  const settled = settleMarket({
    stored: site.stored,
    standing: site.category,
    fresh: founders === "" ? fresh.value : { ...fresh.value, category: founders, synonyms: [], categoryReason: "" },
    siteText: [evidence.headline ?? "", ...pages.map((p) => `${p.title} ${p.text}`)].join(" "),
    scanId: a.scanId,
    at: a.at,
  });
  // The market that stands has its words checked against search volume on this pass's money, keeps its words, takes the kind
  // the first call that read one gave it, and what to watch from every call, since that names what the buyer depends on, not the category.
  const standing = settled.next.current;
  const watched = standing === null ? null : { ...standing, watch: fresh.value.watch };
  const kind = site.stored.homepage?.kind ?? watched?.kind ?? fresh.value.kind;
  const kinded = watched === null || kind === undefined ? watched : { ...watched, kind };
  const current = await withSearchTerms({
    market: kinded,
    locale,
    was: site.stored.area?.place ?? null,
    siteId: a.siteId,
    domain: a.domain,
    siteName: text.siteName,
    cost: a.cost,
    at: a.at,
  });
  // Before the market is stored, so a pass that dies between them starts over on its retry.
  if (site.stored.current === null) await startOver(a.siteId, a.at);
  const written = await writeSiteMarket(a.siteId, {
    stored: { ...settled.next, current, ...(area === undefined ? {} : { area }) },
    // A cleared name is filled in again by the market that stands.
    ...((settled.adopted || site.category === null) && current !== null ? { category: current.category } : {}),
  }, read);
  if (!written) return null;
  log("market_conclusion", {
    siteId: a.siteId,
    adopted: settled.adopted,
    pending: settled.next.pending !== null,
    searchTerm: current?.searchTerm ?? null,
    kind: current?.kind ?? null,
    place: place?.name ?? null,
  });
  return passMarket(current, settled.next.rivalsOverridden, await founderBuyer(a.siteId), place);
}

/** The market with its search terms read where due (never read, or older than `MARKET_TERMS.REFRESH_DAYS`). A read that fails leaves it as it was; the next pass asks again. */
async function withSearchTerms(a: {
  market: MarketConclusion | null;
  siteId: string;
  domain: string;
  siteName: string | null;
  cost: CostContext;
  at: Date;
  locale: Locale;
  /** The place the site was stored as serving before this pass settled it. */
  was: Place | null;
}): Promise<MarketConclusion | null> {
  const { market } = a;
  if (market === null) return null;
  try {
    const [{ termsDue }, { readMarketTerms }, { namesPlace }] = await Promise.all([
      import("@/lib/market/infer/terms"),
      import("@/lib/market/infer/read-terms"),
      import("@/lib/locale/place"),
    ]);
    // Terms read for the whole country are read again for the place, whatever their age.
    const place = a.locale.place;
    const elsewhere = place !== undefined && (market.terms ?? []).some((term) => term.volume > 0 && !namesPlace(term.term, place));
    // And terms read for a place the site no longer serves are read again for where it sells.
    const was = a.was;
    const left =
      was !== null &&
      (place === undefined || place.name.toLowerCase() !== was.name.toLowerCase()) &&
      (market.terms ?? []).some((term) => namesPlace(term.term, was));
    if (!termsDue(market, a.at) && !elsewhere && !left) return market;
    const read = await readMarketTerms(a.cost, { market, siteName: a.siteName, domain: a.domain, at: a.at, locale: a.locale });
    if (read.kind === "unmeasured") {
      log("market_terms_unmeasured", { siteId: a.siteId, reason: read.reason, because: read.because ?? null });
      return market;
    }
    log("market_terms", { siteId: a.siteId, searchTerm: read.value.searchTerm, terms: read.value.terms, needs: read.value.needs });
    return { ...market, ...read.value };
  } catch (error) {
    log("market_terms_failed", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
    return market;
  }
}

/** The searches a pass is about to measure, judged against its market and kept on it, so a search is judged once.
 *  `null` where the call did not come back: the pass measures what it selected and the next pass asks again. Never throws. */
export async function judgeSearchesForPass(a: {
  siteId: string;
  cost: CostContext;
  market: MarketConclusion;
  searches: readonly string[];
}): Promise<MarketConclusion | null> {
  try {
    const [{ judgeSearches }, { withJudged }, { readSiteMarket, writeSiteMarket }] = await Promise.all([
      import("@/lib/market/infer/read-terms"),
      import("@/lib/market/questions/measured"),
      import("@/lib/market/infer/stored"),
    ]);
    const read = await judgeSearches(a.cost, { market: a.market, searches: a.searches, locale: await siteLocale(a.siteId) });
    if (read.kind === "unmeasured") {
      log("market_searches_unmeasured", { siteId: a.siteId, reason: read.reason, because: read.because ?? null });
      return null;
    }
    const judged = withJudged(a.market.judged, read.value);
    const site = await readSiteMarket(a.siteId);
    if (site !== null && site.stored.current !== null) {
      await writeSiteMarket(a.siteId, { stored: { ...site.stored, current: { ...site.stored.current, judged } } }, site);
    }
    log("market_searches", {
      siteId: a.siteId,
      judged: Object.keys(read.value).length,
      off: Object.values(read.value).filter((on) => !on).length,
    });
    return { ...a.market, judged };
  } catch (error) {
    log("market_searches_failed", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/** The founder's own answer about who buys (§5's first question), which outranks the inferred buyer. `null` where none. */
async function founderBuyer(siteId: string): Promise<string | null> {
  try {
    const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
    return (await readBusinessEdits(siteId)).answers.buyers ?? null;
  } catch {
    return null;
  }
}

function passMarket(market: MarketConclusion | null, rivalsOverridden: boolean, founderBuyer: string | null, place: Place | null): PassMarket | null {
  return market === null ? null : { category: market.category, synonyms: market.synonyms, market, rivalsOverridden, founderBuyer, place };
}

/**
 * The second moment: the rivals, from this pass's own report. Answers
 * whether the set the passes measure changed; the next pass measures it.
 */
export async function recheckRivals(a: {
  siteId: string;
  domain: string;
  cost: CostContext;
  report: StoredReport;
  at: Date;
}): Promise<{ changed: boolean; added: readonly RivalConclusion[]; dropped: readonly string[] }> {
  const none = { changed: false, added: [], dropped: [] };
  const [{ readSiteMarket, writeSiteMarket }, { inferRivals }, { settleRivals }, { seenByDomain }, { withoutCategoryBrands, withoutCategoryNames }, { ownKeywords }] =
    await Promise.all([
      import("@/lib/market/infer/stored"),
      import("@/lib/market/infer/infer"),
      import("@/lib/market/infer/stability"),
      import("@/lib/market/infer/presence"),
      import("@/lib/market/rivals/category-name"),
      import("@/lib/market/infer/demand"),
    ]);
  // A pass its ceiling stopped did not finish reading its market: its few answers are no measure of who competes in it.
  if (a.report.stoppedReason === "time_ceiling") {
    log("rival_conclusion_skipped", { siteId: a.siteId, because: "time_ceiling" });
    return none;
  }
  const site = await readSiteMarket(a.siteId);
  const market = site?.stored.current ?? null;
  if (site === null || market === null) return none;

  const text = await siteText(a.domain);
  const locale = await siteLocale(a.siteId);
  // A volume an earlier pass read under the category's own words is no product's, and is not carried into this read.
  const demand = withoutCategoryBrands(market.demand, market, {
    own: ownKeywords({ domain: a.domain, siteName: text.siteName }),
    language: locale.language,
  });
  // A conclusion reached, with or without the model, is the month's re-check.
  const checkedAt = a.at.toISOString();
  // A founder's own rivals stand. Their brand volumes are still read, since a comparison is derived only for a searched name, never under the category's words.
  if (site.stored.rivalsOverridden && market.rivals.length > 0) {
    const weighed = await weighByDemand({ ...a, siteName: text.siteName, demand, rivals: withoutCategoryNames(market.rivals, market, locale.language) });
    let current = market;
    if (weighed !== null) {
      const volume = new Map(weighed.rivals.map((r) => [r.domain, r.volume]));
      const rivals = market.rivals.map((r) => ({ ...r, volume: volume.get(r.domain) ?? 0 }));
      current = { ...market, rivals, demand: weighed.demand };
    }
    await writeSiteMarket(a.siteId, { stored: { ...site.stored, current, rivalsCheckedAt: checkedAt } }, site);
    return none;
  }
  // The report's own derived rivals are the ones in force: the model has nothing to change, once it has named them.
  if (market.rivals.length > 0 && a.report.rivals.kind === "measured" && sameDomains(a.report.rivals.value.map((r) => r.domain), site.competitors)) {
    log("rival_conclusion_skipped", { siteId: a.siteId, because: "unchanged" });
    await writeSiteMarket(a.siteId, { stored: { ...site.stored, rivalsCheckedAt: checkedAt } }, site);
    return none;
  }
  const evidence = marketEvidence({
    domain: a.domain,
    siteName: text.siteName,
    headline: null,
    pages: [],
    products: text.products,
    claims: text.claims,
    report: a.report,
  });
  // No ceiling is read after the stored report, so a call that spent its whole time is not asked again.
  const fresh = await askedFor(site.competitors.length === 0, (because) => because !== "timeout", () => inferRivals(a.cost, evidence, market, RIVAL_CANDIDATES, locale));
  if (fresh.kind === "unmeasured") {
    log("rival_conclusion_unmeasured", { siteId: a.siteId, reason: fresh.reason });
    return none;
  }
  // A candidate is a rival only at a domain that is its own, and one in force that the call did not name is read too: it may be gone.
  const named = new Set(fresh.value.rivals.map((r) => r.domain));
  const check = (rivals: readonly RivalConclusion[]) => withCheckedDomains({ siteId: a.siteId, own: ownOf(a.report), rivals, seen: evidenceDomains(evidence) });
  const [{ rivals: checked, gone, moved }, unnamed] = await Promise.all([
    check(fresh.value.rivals),
    check(market.rivals.filter((r) => site.competitors.includes(r.domain) && !named.has(r.domain))),
  ]);
  // One in force whose new domain is a candidate of this pass is that candidate, never a second rival beside it.
  const held = new Set(checked.map((r) => r.domain));
  const left = [...moved, ...unnamed.moved].filter((r) => held.has(r.to)).map((r) => r.from);
  // A candidate whose name is the category's own words is called by its domain, so no step below reads the category as its brand.
  const candidates = withoutCategoryNames(checked, market, locale.language);
  // The candidates weighed by how often buyers search their brand.
  const weighed = await weighByDemand({ ...a, siteName: text.siteName, demand, rivals: candidates });
  const stored = { ...site.stored, current: { ...market, ...(weighed !== null ? { demand: weighed.demand } : demand === undefined ? {} : { demand }) } };
  // And by what this pass's own first pages and answers show.
  const seen = seenByDomain(evidence, candidates);
  // The first conclusion is the pass's own: setup's rivals were the free report's reading, and stand only where the founder edited them.
  const first = market.rivals.length === 0 && !stored.rivalsOverridden;
  const settled = settleRivals({
    stored,
    standing: first ? [] : site.competitors,
    fresh: weighed?.rivals ?? candidates,
    seen,
    lost: [...fresh.value.sources, ...gone, ...unnamed.gone, ...left],
    scanId: a.report.scanId,
    at: a.at,
  });
  const written = await writeSiteMarket(a.siteId, {
    // A first set is no change for the weekly mail to announce.
    stored: {
      ...settled.next,
      ...(first ? { lastChange: stored.lastChange ?? null } : {}),
      rivalsCheckedAt: checkedAt,
    },
    ...(settled.changed ? { competitors: settled.rivals } : {}),
  }, site);
  if (!written) return none;
  const change = settled.next.lastChange;
  log("rival_conclusion", {
    siteId: a.siteId,
    changed: settled.changed,
    rivals: settled.rivals.length,
    searched: weighed === null ? null : (settled.next.current?.rivals ?? []).map((r) => `${r.name}:${r.volume ?? 0}`),
    seen: candidates.map((r) => `${r.domain}:${seen.get(r.domain)?.firstPage ?? 0}/${seen.get(r.domain)?.named ?? 0}`),
    ownVolume: weighed?.demand.own ?? null,
  });
  return settled.changed && change !== null && change !== undefined
    ? { changed: true, added: change.added, dropped: change.dropped }
    : none;
}

function sameDomains(a: readonly string[], b: readonly string[]): boolean {
  return a.length > 0 && a.length === b.length && a.every((domain) => b.includes(domain));
}

/** The candidates whose domain is their own: each home page read once; a domain that is no site or another company's is put right where the rival's own can be found,
 *  else the rival is dropped. Costs nothing, never throws; changes are logged. */
async function withCheckedDomains(a: {
  siteId: string;
  own: Own;
  rivals: readonly RivalConclusion[];
  seen: Iterable<string>;
}): Promise<{ rivals: readonly RivalConclusion[]; gone: readonly string[]; moved: readonly { from: string; to: string }[] }> {
  try {
    const { verifyRivalDomains } = await import("@/lib/market/rivals/verify");
    const checked = await verifyRivalDomains({ rivals: a.rivals, own: a.own, seen: a.seen });
    if (checked.fixed.length > 0 || checked.dropped.length > 0) {
      log("rival_domains_checked", { siteId: a.siteId, fixed: checked.fixed, dropped: checked.dropped });
    }
    return { rivals: checked.rivals, gone: checked.dropped.map((r) => r.domain), moved: checked.fixed };
  } catch (error) {
    log("rival_domains_failed", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
    return { rivals: a.rivals, gone: [], moved: [] };
  }
}

/** The candidates ordered by brand search demand: one keyword-overview call for names not yet held, on the caller's money.
 *  `null` where it did not come back: the caller keeps the conclusion's order and the next pass asks again. */
async function weighByDemand(a: {
  siteId: string;
  domain: string;
  siteName: string | null;
  cost: CostContext;
  demand: BrandDemand | undefined;
  rivals: readonly RivalConclusion[];
  at: Date;
}): Promise<{ rivals: RivalConclusion[]; demand: BrandDemand } | null> {
  try {
    const [{ readBrandDemand }, { byDemand }] = await Promise.all([
      import("@/lib/market/infer/read-demand"),
      import("@/lib/market/infer/demand"),
    ]);
    const read = await readBrandDemand(a.cost, { ...a, locale: await siteLocale(a.siteId) });
    if (read.kind === "unmeasured") {
      log("rival_demand_unmeasured", { siteId: a.siteId, reason: read.reason, because: read.because ?? null });
      return null;
    }
    return { rivals: byDemand(a.rivals, read.value), demand: read.value };
  } catch (error) {
    log("rival_demand_failed", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/** The rivals re-checked on the pass's own money and stamped with its own date, never the clock's. A failure
 *  changes nothing and says so in the log; the pass goes on. */
export async function recheckRivalsOf(a: { siteId: string; domain: string; cost: CostContext; report: StoredReport; at: Date }): Promise<void> {
  try {
    await recheckRivals(a);
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "rival_conclusion_failed",
        siteId: a.siteId,
        because: error instanceof Error ? error.message : String(error),
      })
    );
  }
}
