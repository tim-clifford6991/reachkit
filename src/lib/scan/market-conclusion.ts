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
import type { ProposedTerms } from "@/lib/market/infer/brief";
import { evidenceDomains, type EvidencePage } from "@/lib/market/infer/evidence";
import type { BrandDemand, Brief, MarketConclusion, RivalConclusion } from "@/lib/market/infer/types";
import type { Profile } from "@/lib/market/questions/profile-types";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { ServedPage } from "@/lib/site-profile/own-words";
import { customerSaid, freePageRead, reportedProfile } from "./brief-input";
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

/** The name the site is stored under, or `null`. */
async function storedName(domain: string): Promise<string | null> {
  try {
    const { readSiteProfile } = await import("@/lib/site-profile");
    return (await readSiteProfile(domain))?.siteName ?? null;
  } catch {
    return null;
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

/** A market concluded where none stood asks its own questions; the topics judged for the market before it are judged again by the week's one judgement, which reads when it was adopted. */
async function startOver(siteId: string, at: Date): Promise<void> {
  await (await import("@/lib/market/prompts/store")).restartPromptSet(siteId, at);
}

/** The standing market as a newer brief leaves it: its name and words stay, what its buyer depends on is the newest, and where the two
 *  are `one` market, a line no page bore out gives way to one a page does. */
function keptCurrent(standing: MarketConclusion, fresh: Omit<MarketConclusion, "rivals">, one: boolean, emptied: boolean): MarketConclusion {
  const next: MarketConclusion = { ...standing, watch: fresh.watch, ...(standing.kind !== undefined || fresh.kind === undefined ? {} : { kind: fresh.kind }) };
  if (!one) return next;
  const said = (market: Omit<MarketConclusion, "rivals">, field: "buyer" | "job"): boolean => market[field] !== "" && market.assumed?.includes(field) === false;
  const takes = (["buyer", "job"] as const).filter((field) => !said(standing, field) && said(fresh, field));
  const assumed = (["buyer", "job"] as const).filter((field) => !said(standing, field) && !said(fresh, field));
  return {
    ...next,
    ...Object.fromEntries(takes.map((field) => [field, fresh[field]])),
    assumed,
    ...(fresh.differentiators.length === 0 && !emptied ? {} : { differentiators: fresh.differentiators }),
  };
}

/** What the first moment hands the pass: what its searches are chosen by, and the market it measures (`null`: the category already stored). */
export interface PassBrief {
  profile: Measured<Profile>;
  /** The job no page says: it chooses searches, and the report, which pages are written from, does not hold it. */
  jobAssumed?: true;
  market: PassMarket | null;
}

type FirstMoment = Parameters<typeof readOrHeld>[0];

/** The first moment, which a failed read never leaves without what the week's searches are chosen by: the brief just read or held, else the site's last report, beside the market that stands. */
export async function concludeMarketForPass(a: FirstMoment): Promise<PassBrief> {
  let read: Brief | undefined;
  let got: PassBrief = { profile: unmeasured("undeterminable", a.at), market: null };
  try {
    got = await readOrHeld(a, (brief) => void (read = brief));
    if (got.profile.kind !== "unmeasured") return got;
  } catch (error) {
    log("market_conclusion_failed", { siteId: a.siteId, because: error instanceof Error ? error.message : String(error) });
  }
  const site = await (await import("@/lib/market/infer/stored")).readSiteMarket(a.siteId).catch(() => null);
  const brief = read ?? site?.stored.brief;
  const profile = brief === undefined ? await reportedProfile(a) : measured(brief.profile, new Date(brief.readAt));
  if (profile === null) return got;
  log("market_from_last_read", { siteId: a.siteId, from: brief === undefined ? "report" : "brief" });
  const market = site === null ? null : passMarket(site.stored.current, site.stored.rivalsOverridden, await founderBuyer(a.siteId), site.stored.area?.place ?? null);
  return { profile, ...jobOf(brief), market };
}

const jobOf = (brief: Brief | undefined): Pick<PassBrief, "jobAssumed"> => (brief?.lines.some((line) => line.about === "job" && line.assumed === true) ? { jobAssumed: true } : {});

/**
 * The brief, and the market it concludes. The site is read where it holds no brief or no market, its pages or the customer's answers changed,
 * a market waits for a second look, or its search terms are due; otherwise the brief held stands and nothing is asked.
 */
async function readOrHeld(a: {
  siteId: string;
  domain: string;
  scanId: string;
  cost: CostContext;
  pages: readonly ServedPage[];
  /** The crawl listed nothing, and `pages` is the home page by itself: enough for a first brief, never to read a held one again. */
  homeAlone?: boolean;
  /** The listing in search, where the site's own pages say too little. */
  listing?: string;
  at: Date;
  /** What the home page's structured data states of its address. */
  stated?: PlaceSignals;
  /** The country and language the pass measures in. */
  measuredIn: Locale;
  /** The pass's own ceilings, read before a lost call is asked again. */
  stopNow: Bounds["stopNow"];
}, onRead: (brief: Brief) => void): Promise<PassBrief> {
  const [{ readSiteMarket, writeSiteMarket }, { briefHash, notThinner, readBrief, unreachedOf }, { settleMarket }, { readSiteReport }, { ownWords, readAgain }] = await Promise.all([
    import("@/lib/market/infer/stored"), import("@/lib/market/infer/brief"), import("@/lib/market/infer/stability"), import("./report"), import("@/lib/site-profile/own-words"),
  ]);
  const unread = (because?: string): Measured<Profile> => unmeasured("undeterminable", a.at, because);
  const site = await readSiteMarket(a.siteId);
  if (site === null) return { profile: unread(), market: null };
  // The pages and searches in hand are of the address, country and language this pass measures, whatever the site's are by now; a site with no pair stored is compared as it stands.
  const { country, language } = localeOf(site.country, site.language) === null ? site : a.measuredIn;
  const read = { ...site, domain: a.domain, country, language };
  const stored = await siteLocale(a.siteId);
  const { current: standing, brief: held } = site.stored;
  const own = a.homeAlone === true && held !== undefined ? [] : await ownWords(a);
  // A site with none of its own words is read from its listing; that never displaces a market or a brief read from its pages.
  const listed = a.listing === undefined ? [] : [{ url: `https://${a.domain}/`, title: "", text: a.listing }];
  const pages = own.length > 0 ? [...own, ...listed] : (held?.pages ?? 0) === 0 ? listed : [];
  // A market the founder named is concluded once under that name: its buyer, words and rivals hang on it.
  const founders = site.stored.categoryOverridden ? (site.category ?? "").trim() : "";
  const was = site.stored.area?.place ?? null;
  const said = await customerSaid(a.siteId, founders);
  const customer = said ?? (founders === "" ? {} : { category: founders });
  const from = { pages: own, hash: briefHash(own, customer) };
  // A brief read with the customer's answers is never read again without them.
  const due = pages.length > 0 && (said !== null || held === undefined) && (held === undefined || standing === null || site.stored.pending !== null || held.hash !== from.hash || (await termsOwed(standing, { place: was, was, at: a.at })));
  const buyer = await founderBuyer(a.siteId);
  const name = await storedName(a.domain);
  const named = async (said: string | null): Promise<string | null> => (said === null ? name : ((await import("@/lib/site-profile/site-name")).brandName([said, name], a.domain) ?? name));

  const before = due ? await readSiteReport(a).catch(() => null) : null;
  const evidence = marketEvidence({ domain: a.domain, siteName: name, headline: headlineOf(pages), pages, report: before, ...(a.stated === undefined ? {} : { stated: a.stated }) });
  const asked = { evidence, from, customer, held, before: due && held === undefined ? await freePageRead(a.siteId) : null, named: site.category, locale: stored, at: a.at };
  const answer = due ? await askedFor(held === undefined || standing === null, () => a.stopNow() === null, () => readBrief(a.cost, asked)) : null;
  if (answer !== null && answer.kind === "unmeasured") log("brief_unmeasured", { siteId: a.siteId, reason: answer.reason, because: answer.because ?? null });
  if (answer === null || answer.kind === "unmeasured") {
    if (a.pages.length > 0 && own.length === 0) log("market_conclusion_unmeasured", { siteId: a.siteId, because: a.pages[0]!.unread ?? null });
    const profile = held === undefined ? unread(answer === null ? "market_not_named" : answer.because) : measured(held.profile, new Date(held.readAt));
    // The crawl stores the name its pages publish, so the brief's is put back over it.
    if (held !== undefined && held.name !== null) await storeReading(a.domain, { siteName: await named(held.name) });
    // A founder's place is still looked up, and the next pass, which reads it stored, is made from that city.
    const area = await settleArea({ siteId: a.siteId, area: site.stored.area, read: undefined, locale: stored });
    if (!sameArea(area, site.stored.area) && !(await writeSiteMarket(a.siteId, { stored: { ...site.stored, ...(area === undefined ? {} : { area }) } }, read))) return { profile, ...jobOf(held), market: null };
    return { profile, ...jobOf(held), market: passMarket(standing, site.stored.rivalsOverridden, buyer, area?.place ?? null) };
  }

  const again = held === undefined || answer.value.brief.pages >= held.pages ? new Map<string, string | null>() : await readAgain(unreachedOf(held, own), a.pages);
  const fresh = notThinner(answer.value, held, own, { again, failed: [...again.values()].includes(null) || a.pages.some((page) => page.unread !== undefined) });
  // A site read before whose pages no longer say a thing says so with an empty list; a first read, a listing and a saved record only add.
  const emptied = held !== undefined && own.length > 0 && site.stored.homepage === undefined;
  const profile = measured(fresh.brief.profile, answer.at);
  onRead(fresh.brief);
  const siteName = await named(fresh.brief.name);
  // Stored before the market, so a pass that dies between them is read again rather than left without it.
  await storeReading(a.domain, {
    siteName,
    ...(fresh.products.length === 0 && !emptied ? {} : { products: fresh.products }),
    ...(fresh.claims.length === 0 && !emptied ? {} : { claims: fresh.claims }),
    ...(fresh.voice === null ? {} : { voice: fresh.voice }),
  });
  // Where it serves is settled before anything is read for the market.
  const area = await settleArea({
    siteId: a.siteId,
    area: site.stored.area,
    read: fresh.market.serves,
    ...(fresh.market.servesBecause === undefined ? {} : { because: fresh.market.servesBecause }),
    locale: stored,
  });
  const place = area?.place ?? null;
  const locale: Locale = { country: stored.country, language: stored.language, ...(place === null ? {} : { place }) };

  const settled = own.length === 0 && standing !== null ? { next: site.stored, adopted: false } : settleMarket({
    stored: site.stored,
    standing: site.category,
    fresh: founders === "" ? fresh.market : { ...fresh.market, category: founders, synonyms: [], categoryReason: "" },
    siteText: [evidence.headline ?? "", ...pages.map((p) => `${p.title} ${p.text}`)].join(" "),
    scanId: a.scanId,
    at: a.at,
  });
  const inForce = settled.next.current;
  const one = own.length > 0 && settled.next.pending === null;
  const kept = inForce === null || settled.adopted ? inForce : keptCurrent(inForce, fresh.market, one, emptied);
  // The kind a business with no website gave at setup is never concluded over.
  const given = site.stored.homepage?.kind;
  const current = await withSearchTerms({
    market: kept === null || given === undefined ? kept : { ...kept, kind: given },
    // Searches proposed for a market that only waits are not the standing one's.
    proposed: settled.next.pending === null ? fresh.proposed : null,
    locale,
    was,
    siteId: a.siteId,
    domain: a.domain,
    siteName,
    cost: a.cost,
    at: a.at,
  });
  // Before the market is stored, so a pass that dies between them starts over on its retry.
  if (standing === null) await startOver(a.siteId, a.at);
  const written = await writeSiteMarket(a.siteId, {
    stored: { ...settled.next, current, brief: fresh.brief, ...(area === undefined ? {} : { area }) },
    // A cleared name is filled in again by the market that stands.
    ...((settled.adopted || site.category === null) && current !== null ? { category: current.category } : {}),
  }, read);
  if (!written) return { profile, ...jobOf(fresh.brief), market: null };
  log("market_conclusion", {
    siteId: a.siteId,
    adopted: settled.adopted,
    pending: settled.next.pending !== null,
    searchTerm: current?.searchTerm ?? null,
    kind: current?.kind ?? null,
    place: place?.name ?? null,
    assumed: fresh.brief.lines.filter((line) => line.assumed).length,
    lines: fresh.brief.lines.length,
  });
  return { profile, ...jobOf(fresh.brief), market: passMarket(current, settled.next.rivalsOverridden, buyer, place) };
}

async function storeReading(domain: string, reading: Parameters<typeof import("@/lib/site-profile").writeSiteReading>[1]): Promise<void> {
  await (await import("@/lib/site-profile")).writeSiteReading(domain, reading);
}

/** Whether the market's terms are to be read: never read, a month old, or read for another place than the one it now serves. */
async function termsOwed(market: MarketConclusion, a: { place: Place | null; was: Place | null; at: Date }): Promise<boolean> {
  const [{ termsDue }, { namesPlace }] = await Promise.all([import("@/lib/market/infer/terms"), import("@/lib/locale/place")]);
  const { place, was } = a, terms = market.terms ?? [];
  // Terms read for the whole country are read again for the place, whatever their age, and terms read for a place the site no longer serves for where it sells.
  const elsewhere = place !== null && terms.some((term) => term.volume > 0 && !namesPlace(term.term, place));
  const left = was !== null && place?.name.toLowerCase() !== was.name.toLowerCase() && terms.some((term) => namesPlace(term.term, was));
  return termsDue(market, a.at) || elsewhere || left;
}

/** The market with its search terms read where due (never read, or older than `MARKET_TERMS.REFRESH_DAYS`). A read that fails leaves it as it was; the next pass asks again. */
async function withSearchTerms(a: {
  market: MarketConclusion | null;
  /** The searches the brief proposes for it, or `null`. */
  proposed: ProposedTerms | null;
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
  if (market === null || a.proposed === null) return market;
  try {
    if (!(await termsOwed(market, { place: a.locale.place ?? null, was: a.was, at: a.at }))) return market;
    const { readMarketTerms } = await import("@/lib/market/infer/read-terms");
    const read = await readMarketTerms(a.cost, { market, proposed: a.proposed, siteName: a.siteName, domain: a.domain, at: a.at, locale: a.locale });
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

  const siteName = await storedName(a.domain);
  const locale = await siteLocale(a.siteId);
  // A volume an earlier pass read under the category's own words is no product's, and is not carried into this read.
  const demand = withoutCategoryBrands(market.demand, market, {
    own: ownKeywords({ domain: a.domain, siteName }),
    language: locale.language,
  });
  // A conclusion reached, with or without the model, is the month's re-check.
  const checkedAt = a.at.toISOString();
  // A founder's own rivals stand. Their brand volumes are still read, since a comparison is derived only for a searched name, never under the category's words.
  if (site.stored.rivalsOverridden && market.rivals.length > 0) {
    const weighed = await weighByDemand({ ...a, siteName, demand, rivals: withoutCategoryNames(market.rivals, market, locale.language) });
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
    siteName,
    headline: null,
    pages: [],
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
  const weighed = await weighByDemand({ ...a, siteName, demand, rivals: candidates });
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
