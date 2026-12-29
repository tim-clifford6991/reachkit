// src/lib/scan/pass/market.ts — reading the market: the profile, the searches and the twelve chosen.
import { BATTERY, MARKET_TERMS, PRICE_BOOK, PROFILE_HEDGE_MS, SELECTION, STAGE_BUDGETS, TRACKED_PROMPTS, TRACKED_QUESTIONS_MAX } from "@/lib/config/constants";
import { deriveMarketSet, joinMarketSets, type NeedRows, type SuggestionRow } from "@/lib/market/questions/market-set";
import { phraseQuestions, templateQuestions } from "@/lib/market/questions/phrase";
import { deriveProfile, type Profile } from "@/lib/market/questions/profile";
import { selectTwelve, type SelectedSearch } from "@/lib/market/questions/select";
import { isShort, seedLadder, selectWidened } from "@/lib/market/questions/widen";
import { offeringSeeds, offeringsOf, spreadAcrossOfferings } from "@/lib/market/questions/offerings";
import { marketSeeds, measuredMarketOf, unjudged } from "@/lib/market/questions/measured";
import type { Locale, Place } from "@/lib/locale/locales";
import { localSearch } from "@/lib/locale/place";
import type { DomainMeasurement } from "@/lib/measure";
import { measured, unmeasured } from "@/lib/measure/measured";
import { readSiteCategory } from "../site-category";
import { affordsSeed, questionsAffordable } from "../budgets";
import type { Bounds } from "../ceilings";
import { searchFootprintOf, type ThinFootprint } from "../search-footprint";
import { attempt, failed, localeOfPass, poolOf, type StageArgs, type StageFailure } from "./sections";
import { holdsTown, inPlace, outOfPlace, townFromPage } from "./place";
import { sizeTrackedRivals } from "./rivals";
import { provenBeforeBuying } from "@/lib/market/footprint";
import { ownSizeOf } from "@/lib/opportunities/winnability/bars";

/** What the profile call reads (§6.7 step 1): the site's own home and pricing text, or `null` where there is none.
 *  A site bot protection kept the reader off, whose home page did not answer in time or says nothing of what it sells has no text of its own;
 *  only then is its listing in search (stage one's ranked rows, with titles and snippets) read instead. A listing too thin to name a market is not read, and the reason kept. */
export function marketReadingOf(
  a: StageArgs,
  measurement: DomainMeasurement
): { home: string; pricing?: string } | { search: string } | null {
  if (measurement.text.home !== null && measurement.homeWordless !== true) {
    return {
      home: measurement.text.home,
      ...(measurement.text.pricing === null ? {} : { pricing: measurement.text.pricing }),
    };
  }
  // And so is one whose home page did not answer in time.
  if (measurement.protection === undefined && measurement.homeTimedOut !== true && measurement.homeWordless !== true) return null;
  return listingReadingOf(a, measurement);
}

/** The site's listing in search as the profile call's reading, or `null`
 *  where it is too thin to name a market from (and why is kept). */
function listingReadingOf(a: StageArgs, measurement: DomainMeasurement): { search: string } | null {
  const footprint = searchFootprintOf({ domain: a.domain, rows: measurement.ownRankedRows });
  if (footprint.kind === "thin") {
    a.sections.marketThin = footprint.because;
    logMarketFromSearch({ read: false, because: footprint.because, searches: footprint.searches, descriptive: footprint.descriptive });
    return null;
  }
  logMarketFromSearch({ read: true, searches: footprint.searches, descriptive: footprint.descriptive, pages: footprint.pages });
  return { search: footprint.text };
}

/** Whether the stage still has time to ask for the profile again. */
function roomForAnotherProfile(bounds: Bounds): boolean {
  return bounds.stopNow() === null && bounds.remainingMs() >= PROFILE_HEDGE_MS;
}

type ProfileRead = Awaited<ReturnType<typeof deriveProfile>> | StageFailure;

/** The profile call, sent once more if it has not settled in `PROFILE_HEDGE_MS`, since the model's slow tail outlives the stage clock.
 *  The first to answer is read; the other is aborted and awaited so its billed call is ledgered. */
async function hedgedProfile(a: StageArgs, reading: NonNullable<ReturnType<typeof marketReadingOf>>, abandoned: () => boolean): Promise<ProfileRead> {
  const stop = new AbortController();
  // No call outlives the stage's own clock (the pass's on a paid tier), so none is left unledgered when the pass ends.
  const deadline = setTimeout(() => stop.abort(), a.bounds.remainingMs());
  const ask = (): Promise<ProfileRead> => attempt("reading_your_market", () => deriveProfile(a.cost, { locale: localeOfPass(a), ...reading }, stop.signal));
  const answered = (read: ProfileRead): boolean => !failed(read) && read.kind !== "unmeasured";
  try {
    const first = ask();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = await Promise.race([first.then(() => false), new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), PROFILE_HEDGE_MS)))]);
    clearTimeout(timer);
    if (!slow || abandoned() || a.bounds.stopNow() !== null) return await first;
    const calls = [first, ask()];
    const read = await new Promise<ProfileRead>((resolve) => {
      let pending = 2;
      for (const call of calls) void call.then((settled) => (answered(settled) || --pending === 0 ? resolve(settled) : undefined));
    });
    stop.abort();
    await Promise.all(calls);
    return read;
  } finally {
    clearTimeout(deadline);
  }
}

/** Counts only: never a search, a title or a snippet. */
function logMarketFromSearch(fields: { read: boolean; because?: ThinFootprint; searches?: number; descriptive?: number; pages?: number }): void {
  console.log(JSON.stringify({ event: "market_from_search", ...fields }));
}

/** §6.7 steps 1–4: profile → measured market → the twelve → their wording.
 *  Each step's failure stops the chain at that step and leaves everything
 *  after it on the arm it was initialised with; nothing downstream is
 *  synthesised from a step that did not answer. */
export async function readMarket(a: StageArgs, abandoned: () => boolean): Promise<void> {
  const { bounds, cost, sections } = a;
  const measurement = sections.measurement;
  if (measurement === null) return;
  const pages = marketReadingOf(a, measurement);
  if (pages === null) return;
  let reading = pages;

  let profile = await hedgedProfile(a, pages, abandoned);
  if (abandoned()) return;
  // The pages were read but the model gave no profile or named no category: a site that ranks has a listing in search, read in their place
  // as for a bot-protected site, but only where the pass still has time for this call and the phrasing after it.
  if ((failed(profile) || profile.kind === "unmeasured" || profile.value.category === "") && "home" in reading && roomForAnotherProfile(bounds)) {
    const listing = listingReadingOf(a, measurement);
    // With no listing to read, a call that gave no answer at all is asked of the pages once more: one fast failure must not cost the market.
    const unanswered = failed(profile) || profile.kind === "unmeasured";
    // A thin listing is not why a model that never answered named no market.
    if (unanswered) a.sections.marketThin = null;
    const again = listing ?? (unanswered ? reading : null);
    if (again !== null) {
      reading = again;
      profile = await hedgedProfile(a, again, abandoned);
      if (abandoned()) return;
    }
  }
  if (failed(profile)) return;
  // The model was told to name no category the pages or the listing do not
  // support. Where it named none, a paying site is measured under the
  // category it holds, read now since it may have been saved after the pass
  // was claimed; one holding none has its market read off its crawled pages
  // below. Where those name none either, or none was read, there is no market, and none is guessed.
  let measuredUnder = a.category;
  const notNamed = (): void => {
    sections.marketThin = "market_not_named";
    logMarketFromSearch({ read: false, because: "market_not_named" });
  };
  if (profile.kind !== "unmeasured" && profile.value.category === "") {
    measuredUnder = !a.parameters.measuresStatedPlace && a.siteId !== undefined ? ((await readSiteCategory(a.siteId).catch(() => undefined)) ?? a.category) : undefined;
    if (abandoned()) return;
    const crawled = !a.parameters.measuresStatedPlace && a.siteId !== undefined && (sections.pagesRead ?? []).some((page) => page.unread === undefined);
    if (measuredUnder === undefined && !crawled) return notNamed();
    sections.concludedCategory = measuredUnder;
  }
  // Not recorded until the crawled pages have named the market, so a pass cut off before then has read none.
  const unnamed = profile.kind !== "unmeasured" && profile.value.category === "" && measuredUnder === undefined;
  if ("search" in reading && profile.kind !== "unmeasured" && !unnamed) sections.marketFrom = "search";
  if (!unnamed) sections.profile = profile;
  if (profile.kind === "unmeasured") return;
  // On a paying site the customer's corrections to who buys and what the business does choose its searches; the report keeps the profile as read.
  const selecting = a.siteId !== undefined && !a.parameters.measuresStatedPlace ? await withFounderEdits(a.siteId, profile.value) : profile.value;
  if (abandoned()) return;
  // A town is the market of a business that sells there, by the rule a paid pass holds its place to; one read as selling nationally or beyond,
  // or as software, is measured in its country whatever address its home page states. The seeds below first read the town.
  const placedIn = sections.measurement?.locale.place;
  if (a.parameters.measuresStatedPlace && sections.placeFrom !== null && placedIn !== undefined && !holdsTown(placedIn, selecting, measurement, a.domain)) {
    outOfPlace(sections);
  }

  // The market is ReachKit's to keep current: re-checked here, before anything is bought, so this pass seeds and measures the market that stands.
  let synonyms: readonly string[] = [];
  if (!a.parameters.measuresStatedPlace && a.siteId !== undefined && sections.pagesRead !== null) {
    try {
      const { concludeMarketForPass } = await import("../market-conclusion");
      const concluded = await concludeMarketForPass({
        siteId: a.siteId,
        domain: a.domain,
        scanId: a.scanId,
        cost,
        pages: sections.pagesRead,
        ...("search" in reading ? { listing: reading.search } : {}),
        at: a.startedAt,
        measuredIn: measurement.locale,
        stopNow: () => bounds.stopNow(),
        unnamed,
        ...(measurement.stated === undefined ? {} : { stated: measurement.stated }),
      });
      if (abandoned()) return;
      if (concluded !== null) {
        // From here the pass measures where the business serves: the place this conclusion settled, or none.
        const country: Locale = { country: measurement.locale.country, language: measurement.locale.language };
        sections.measurement = { ...measurement, locale: concluded.place === null ? country : { ...country, place: concluded.place } };
        measuredUnder = concluded.category;
        synonyms = concluded.synonyms;
        sections.concludedCategory = concluded.category;
        sections.market = concluded.market;
        sections.founderBuyer = concluded.founderBuyer;
        // A market concluded for the first time holds no rivals yet: the tracked ones stand, never none.
        if (!concluded.rivalsOverridden && concluded.market.rivals.length > 0) {
          sections.poolRivals = new Set(concluded.market.rivals.map((r) => r.domain));
        }
      }
    } catch (error) {
      console.log(
        JSON.stringify({
          event: "market_conclusion_failed",
          because: error instanceof Error ? error.message : String(error),
        })
      );
    }
  }

  if (unnamed) {
    if (sections.market === null) return notNamed();
    sections.profile = profile;
  }

  // Where the structured data named no town, the town the profile call read off the page's own words, once the vendor's list holds it.
  if (a.parameters.measuresStatedPlace && sections.measurement !== null && localeOfPass(a).place === undefined) {
    const fromPage = await townFromPage(selecting.town, sections.measurement);
    if (abandoned()) return;
    if (fromPage !== null && holdsTown(fromPage.place, selecting, measurement, a.domain)) inPlace(sections, fromPage);
  }

  // Thin markets: the first seed is the one every pass buys; the rest of the ladder is bought one seed at a time, only while short,
  // except the market's other names (its searched terms, else a concluded market's synonyms), bought with the first inside the three extra purchases.
  const place = localeOfPass(a).place;
  const searched = marketSeeds(sections.market, place);
  // A local business's market is bought for its place, so every seed is the service plus the place.
  const ladder = seedLadder(selecting, measuredUnder, synonyms, searched);
  const seeds = place === undefined ? ladder : [...new Set(ladder.map((seed) => localSearch(seed, place)))];
  // The other lines the business sells are bought with the first while the purse holds each of them and the questions after.
  const lines = offeringSeeds(selecting).filter((_, i) =>
    affordsSeed({ remainingCents: bounds.remainingCents() - (i + 1) * PRICE_BOOK.SUGGESTIONS_COST_C, selected: BATTERY.QUESTIONS, priority: a.parameters.serpPriority })
  );
  const withFirst = (searched.length > 0 ? searched : [...lines, ...synonyms]).map((seed) => (place === undefined ? seed : localSearch(seed, place)));
  const boughtWithFirst = (seed: string): boolean => withFirst.some((x) => x.trim().toLowerCase() === seed.toLowerCase());
  const leading = seeds.slice(1).findIndex((seed) => !boughtWithFirst(seed));
  const upfront = Math.min(leading === -1 ? seeds.length - 1 : leading, a.parameters.extraSeeds);
  // The site's footprint, read before any market is bought: each suggestions purchase asks only for rows inside its window,
  // and selection never takes a search outsized for it (SPEC §0 *Footprint*).
  const proven = await provenBeforeBuying({ ...(a.siteId === undefined ? {} : { siteId: a.siteId }), domain: a.domain, profile: selecting, market: sections.market, ranked: measurement.ownRankedRows, at: a.startedAt });
  if (abandoned() || bounds.stopNow() !== null) return;
  sections.proven = proven;
  const ownRanked = ownSizeOf(measurement.ownRanked, proven);

  // The market's other names are its words too, so a search in them is on-market; the market in force says which searches are measured and which never are.
  let measuredMarket = measuredMarketOf(sections.market, place);
  const category = (): Pick<Parameters<typeof selectTwelve>[0], "category" | "synonyms" | "measured" | "place"> => ({
    ...(measuredUnder === undefined ? {} : { category: measuredUnder }),
    synonyms: [...synonyms, ...searched],
    ...(measuredMarket === undefined ? {} : { measured: measuredMarket }),
    // A free pass with a town has no market to say where it measures; the town is no part of what the business sells.
    ...(place === undefined ? {} : { place }),
  });
  // A business that sells several lines has its searches spread across them by weight, chosen from twice as many.
  const offerings = offeringsOf(selecting);
  const spread = (pick: (limit: number) => SelectedSearch[], limit: number = BATTERY.QUESTIONS): SelectedSearch[] =>
    offerings.length < 2 ? pick(limit) : spreadAcrossOfferings(pick(limit * 2), offerings, limit, selecting.language);
  const widen = (floors?: readonly number[], limit?: number): SelectedSearch[] => {
    const rows = sections.marketRows;
    return spread(
      (wanted) =>
        selectWidened({
          profile: selecting,
          suggestions: rows.kind === "unmeasured" ? [] : rows.value,
          pool: poolOf(sections),
          ownRanked,
          proven,
          ...category(),
          ...(floors === undefined ? {} : { floors }),
          limit: wanted,
        }),
      limit
    );
  };
  // Chosen from the ranked rows already held, so a clock that runs out on the keyword read still leaves searches to ask.
  sections.selected = widen();
  const market = await attempt("reading_your_market", () =>
    deriveMarketSet(cost, { seeds: seeds.slice(0, 1 + upfront), ownRanked, proven, locale: localeOfPass(a) })
  );
  if (abandoned()) return;
  // Suggestions that did not come back are not the end of the market: they are asked for again below while the pass is short, and the site's ranked rows
  // and any rival's are the pool selection widens into. Where none answered, the questions come from the pool alone and the record says so.
  const suggestionsRead = !failed(market) && market.kind !== "unmeasured";
  sections.marketRows = failed(market) ? unmeasured("undeterminable", a.startedAt) : market;
  const bought: readonly SuggestionRow[] = suggestionsRead ? market.value : [];

  // Before a search is worded and asked, those the market holds no judgement for are judged (the twelve and the next twelve in one call)
  // and the twelve are chosen again without the off-market ones.
  const judgeThenPhrase = async (): Promise<void> => {
    const marketNow = sections.market;
    if (measuredMarket !== undefined && marketNow !== null && a.siteId !== undefined && bounds.stopNow() === null) {
      if (unjudged(sections.selected, measuredMarket).length > 0) {
        const { judgeSearchesForPass } = await import("../market-conclusion");
        const judged = await judgeSearchesForPass({
          siteId: a.siteId,
          cost,
          market: marketNow,
          searches: unjudged(widen(undefined, BATTERY.QUESTIONS * 2), measuredMarket),
        });
        if (abandoned()) return;
        if (judged !== null) {
          sections.market = judged;
          measuredMarket = measuredMarketOf(judged, place);
          sections.selected = widen();
        }
      }
    }
    await phrase(a, abandoned);
    if (!abandoned()) await readNeeds(a, ownRanked);
  };

  sections.selected = spread((limit) => selectTwelve({ profile: selecting, market: [...bought], ownRanked, proven, ...category(), limit }));
  if (!isShort(sections.selected)) return judgeThenPhrase();

  // Short. Widen in SPEC §6's order, stopping as soon as twelve survive:
  // the ranked rows the pass already buys join the pool (the rivals' are
  // read now rather than in `checking_your_presence`, which then sizes
  // nothing), then further seeds at the first step, then the lower steps.
  if (a.parameters.sizesRivals && bounds.stopNow() === null) await sizeTrackedRivals(a);
  if (abandoned()) return;
  sections.selected = widen([SELECTION.volumeFloorPerMonth]);
  // What the pass would ask if it stopped here. The free path reads every
  // volume step, because that is what it falls back to below.
  const held = (): number =>
    a.parameters.ladderStopsAt === "questions" ? widen().length : sections.selected.length;
  const readEnough = (): boolean =>
    a.parameters.ladderStopsAt === "questions"
      ? held() >= SELECTION.freeLadderMinQuestions
      : !isShort(sections.selected);

  for (const seed of seeds.slice(suggestionsRead ? 1 + upfront : 0, 1 + a.parameters.extraSeeds)) {
    if (readEnough() || bounds.stopNow() !== null) break;
    // Widening never spends what the questions already held are asked with.
    if (!affordsSeed({ remainingCents: bounds.remainingCents(), selected: held(), priority: a.parameters.serpPriority })) break;
    // What the pass asks if the clock runs out on this read.
    sections.selected = widen();
    const more = await attempt("reading_your_market", () => deriveMarketSet(cost, { seeds: [seed], ownRanked, proven, locale: localeOfPass(a) }));
    if (abandoned()) return;
    if (failed(more)) break;
    sections.marketRows = joinMarketSets(sections.marketRows, more);
    sections.selected = widen([SELECTION.volumeFloorPerMonth]);
  }

  if (isShort(sections.selected)) sections.selected = widen();
  // Nobody read this market: that is unread, never a market with no searches in it.
  if (sections.marketRows.kind === "unmeasured" && sections.selected.length === 0) return;
  return judgeThenPhrase();
}

/** Everything a paid pass may still ask: the twelve's searches, and each tracked question's search and engines. */
const ASKS_LEFT = BATTERY.QUESTIONS + TRACKED_QUESTIONS_MAX * (1 + TRACKED_PROMPTS.ENGINES);

/** The keyword rows of each of the buyer's needs, for the country: the stored ones at 0¢, and `NEEDS_BOUGHT` more while the purse still
 *  holds every question. A site with no concluded market has none. */
export async function readNeeds(a: StageArgs, ownRanked: number): Promise<void> {
  const { bounds, sections } = a;
  const { country, language } = localeOfPass(a);
  let bought = 0;
  const mayBuy = (): boolean => bought < MARKET_TERMS.NEEDS_BOUGHT && affordsSeed({ remainingCents: bounds.remainingCents(), selected: ASKS_LEFT, priority: a.parameters.serpPriority }) && ++bought > 0;
  // A need the vendor holds no rows for keeps that answer for its 30 days.
  const cost: StageArgs["cost"] = { ...a.cost, recordFetch: (call) => a.cost.recordFetch({ ...call, emptyHolds: true, mayBuy }) };
  const read: NeedRows[] = [];
  for (const { term, volume } of sections.market?.needs ?? []) {
    if (bounds.stopNow() !== null) break;
    const found = await attempt("reading_your_market", () =>
      deriveMarketSet(cost, { seeds: [term], ownRanked, proven: sections.proven, locale: { country, language } })
    );
    const rows = failed(found) || found.kind === "unmeasured" ? [] : found.value;
    const own = volume > 0 && !rows.some((row) => row.keyword.toLowerCase() === term.toLowerCase()) ? [{ keyword: term, volume }] : [];
    read.push({ need: term, rows: [...own, ...rows] });
  }
  if (!sections.sealed) sections.needRows = read;
}

/** The profile with the customer's own corrections applied; the profile as read where their edits cannot be read. */
async function withFounderEdits(siteId: string, profile: Profile): Promise<Profile> {
  try {
    const [{ readBusinessEdits }, { profileWithEdits }] = await Promise.all([
      import("@/lib/site-profile/business/edits"),
      import("@/lib/business/understanding"),
    ]);
    return profileWithEdits(profile, await readBusinessEdits(siteId));
  } catch {
    return profile;
  }
}

/** The chosen searches as questions in the template's words, as many as `purseCents` can ask: they stand where the model's wording is late or lost,
 *  and where the stage's clock ran out before they were worded. */
export function askAsChosen(a: StageArgs, purseCents: number): void {
  const { sections } = a;
  if (sections.questions.kind !== "unmeasured") return;
  const place = localeOfPass(a).place;
  if (a.parameters.measuresStatedPlace && place !== undefined) sections.selected = inTheTown(sections.selected, place);
  if (a.parameters.questionsFitThePurse) sections.selected = whatThePurseCanAsk(sections.selected, purseCents, a.parameters.serpPriority);
  if (sections.selected.length > 0) sections.questions = measured(templateQuestions(sections.selected, localeOfPass(a)), new Date());
}

/** §6.7 step 4: the selected searches, worded, as many as the pass can pay to ask. */
async function phrase(a: StageArgs, abandoned: () => boolean): Promise<void> {
  const { bounds, cost, sections } = a;
  if (bounds.stopNow() !== null) return;
  askAsChosen(a, bounds.remainingCents());
  const questions = await attempt("reading_your_market", () =>
    phraseQuestions(cost, { selected: sections.selected, locale: localeOfPass(a), signal: AbortSignal.timeout(bounds.remainingMs()) })
  );
  if (!failed(questions) && !abandoned()) sections.questions = questions;
}

/** The searches a free pass asks for a business with a town, each asked of the town: a "near me" search answers for wherever it is asked from,
 *  so each becomes the service plus the town (`localSearch`). Two that become one are asked once, in selection order, each keeping its listed volume. */
function inTheTown(selected: readonly SelectedSearch[], place: Place): SelectedSearch[] {
  const seen = new Set<string>();
  const out: SelectedSearch[] = [];
  for (const search of selected) {
    const keyword = localSearch(search.keyword, place);
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(keyword === search.keyword ? search : { ...search, keyword, rank: out.length + 1 });
  }
  return out.map((search, i) => (search.rank === i + 1 ? search : { ...search, rank: i + 1 }));
}

/** The questions the money left can ask: the market ladder and the twelve share one purse, and fewer questions each with an answer beat a report with gaps.
 *  Runs before phrasing, so no model call words an unasked question. The purse is read as `asking_the_twelve` reads it: its row or what the market left
 *  (`twelveCentsAfter`), whichever is smaller, never more than the pass has. Too few to plan from is `MARKET_QUESTION_FLOOR`'s reading, not a floor here. */
function whatThePurseCanAsk(selected: SelectedSearch[], purseCents: number, priority: StageArgs["parameters"]["serpPriority"]): SelectedSearch[] {
  const purse = Math.min(STAGE_BUDGETS.asking_the_twelve.cents, purseCents);
  const afforded = questionsAffordable(purse, priority);
  if (afforded >= selected.length) return selected;
  console.log(
    JSON.stringify({
      event: "questions_afforded",
      selected: selected.length,
      afforded,
      purseCents: Number(purse.toFixed(4)),
    })
  );
  return selected.slice(0, afforded);
}
