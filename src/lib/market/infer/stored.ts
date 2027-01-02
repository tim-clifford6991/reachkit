// src/lib/market/infer/stored.ts — `sites.market`, read and written. The one module that touches
// the column: the passes and setup write conclusions through it, and the founder's saves set the
// overrides through it.
import { dbAdmin, type Database, type Json, type TablesUpdate } from "@/lib/db";
import { areaOf, placeOf, placeText, samePlace, type ServingArea } from "@/lib/locale/place";
import { DEFAULT_LOCALE, isCountry, ownLanguage, type Locale } from "@/lib/locale/locales";
import { isBusinessKind } from "@/lib/market/kinds";
import { mayMoveTo } from "@/lib/test-customer/mark";
import { registrableDomain } from "../rivals/domains";
import type { MarketChange, StoredMarketWithChange } from "./stability";
import { homepageOf } from "../homepage";
import { EMPTY_STORED_MARKET, type BrandDemand, type Brief, type BriefLine, type MarketConclusion, type MarketTerm, type RivalConclusion } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function rivalsOf(value: unknown): RivalConclusion[] {
  if (!Array.isArray(value)) return [];
  const out: RivalConclusion[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const domain = registrableDomain(str(entry.domain) ?? "");
    if (domain === null) continue;
    const basis = entry.basis === "ai_answer" || entry.basis === "ranks" ? entry.basis : "same_job";
    out.push({
      domain,
      name: str(entry.name) ?? domain,
      basis,
      reason: str(entry.reason) ?? "",
      ...(Array.isArray(entry.searchNames) ? { searchNames: strings(entry.searchNames) } : {}),
      // Only where a pass has read it.
      ...(typeof entry.volume === "number" && entry.volume >= 0 ? { volume: entry.volume } : {}),
      ...(entry.closeness === "partial" ? { closeness: "partial" as const } : {}),
      ...(entry.national === true ? { national: true as const } : {}),
    });
  }
  return out;
}

function termsOf(value: unknown): MarketTerm[] {
  if (!Array.isArray(value)) return [];
  const out: MarketTerm[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const term = (str(entry.term) ?? "").trim();
    if (term === "") continue;
    const volume = typeof entry.volume === "number" && entry.volume > 0 ? entry.volume : 0;
    out.push({ term, volume, ...(entry.polluted === true ? { polluted: true as const } : {}) });
  }
  return out;
}

function demandOf(value: unknown): BrandDemand | null {
  if (!isRecord(value)) return null;
  const at = str(value.at);
  if (at === null) return null;
  const brands: Record<string, number> = {};
  if (isRecord(value.brands)) {
    for (const [keyword, volume] of Object.entries(value.brands)) {
      if (typeof volume === "number" && volume >= 0) brands[keyword] = volume;
    }
  }
  const searches: Record<string, number> = {};
  if (isRecord(value.searches)) {
    for (const [search, volume] of Object.entries(value.searches)) {
      if (typeof volume === "number" && volume >= 0) searches[search] = volume;
    }
  }
  return {
    at,
    own: typeof value.own === "number" && value.own > 0 ? value.own : 0,
    brands,
    ...(isRecord(value.searches) ? { searches } : {}),
  };
}

function conclusionOf(value: unknown): MarketConclusion | null {
  if (!isRecord(value)) return null;
  const category = str(value.category);
  if (category === null || category.trim() === "") return null;
  return {
    buyer: str(value.buyer) ?? "",
    job: str(value.job) ?? "",
    category,
    synonyms: strings(value.synonyms),
    differentiators: strings(value.differentiators),
    ...(Array.isArray(value.assumed) ? { assumed: (["buyer", "job"] as const).filter((field) => strings(value.assumed).includes(field)) } : {}),
    notOurMarket: strings(value.notOurMarket),
    ...(Array.isArray(value.watch) ? { watch: strings(value.watch) } : {}),
    categoryReason: str(value.categoryReason) ?? "",
    rivals: rivalsOf(value.rivals),
    // Only where a pass has read them, so "never read" stays distinct from "read, and nothing is
    // searched".
    ...(str(value.termsAt) === null
      ? {}
      : { terms: termsOf(value.terms), searchTerm: str(value.searchTerm), termsAt: str(value.termsAt)!, ...(Array.isArray(value.needs) ? { needs: termsOf(value.needs) } : {}) }),
    // Likewise, "never read" is not "read, and nobody searches it".
    ...(demandOf(value.demand) === null ? {} : { demand: demandOf(value.demand)! }),
    // The searches a pass judged against this market.
    ...(isRecord(value.judged)
      ? { judged: Object.fromEntries(Object.entries(value.judged).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")) }
      : {}),
    // Only where a conclusion said.
    ...(isBusinessKind(value.kind) ? { kind: value.kind } : {}),
    ...(value.serves === null
      ? { serves: null }
      : isRecord(value.serves) && placeOf(value.serves.name, value.serves.region) !== null
        ? { serves: placeOf(value.serves.name, value.serves.region) }
        : {}),
  };
}

const ABOUT: readonly string[] = ["buyer", "job", "product", "claim", "difference"] satisfies BriefLine["about"][];

/** `null` where the column holds none, or one no search could be chosen by. */
function briefOf(value: unknown): Brief | null {
  if (!isRecord(value) || !isRecord(value.profile) || str(value.profile.category) === null) return null;
  const p = value.profile;
  const lines = (Array.isArray(value.lines) ? value.lines : []).filter((line): line is BriefLine => isRecord(line) && ABOUT.includes(str(line.about) ?? "") && str(line.text) !== null && str(line.at) !== null);
  const industry = (Array.isArray(value.industry) ? value.industry : []).filter(isRecord).map((one) => ({ name: str(one.name) ?? "", domain: str(one.domain) ?? "", sets: str(one.sets) ?? "" }));
  return {
    name: str(value.name),
    profile: {
      ...(p as unknown as Brief["profile"]),
      job: str(p.job) ?? "",
      offeringType: str(p.offeringType) ?? "",
      audienceTerms: strings(p.audienceTerms),
      namedRivals: strings(p.namedRivals),
      vocabulary: strings(p.vocabulary),
      brandTokens: strings(p.brandTokens),
    },
    lines,
    industry: industry.filter((one) => one.name !== "" && one.domain !== ""),
    readAt: str(value.readAt) ?? "",
    hash: str(value.hash) ?? "",
    pages: typeof value.pages === "number" ? value.pages : 0,
  };
}

function changeOf(value: unknown): MarketChange | null {
  if (!isRecord(value)) return null;
  const scanId = str(value.scanId);
  const at = str(value.at);
  if (scanId === null || at === null) return null;
  const c = isRecord(value.category) ? value.category : null;
  const to = c === null ? null : str(c.to);
  return {
    scanId,
    at,
    category: c === null || to === null ? null : { from: str(c.from), to, reason: str(c.reason) ?? "" },
    added: rivalsOf(value.added),
    dropped: strings(value.dropped),
  };
}

/** One market's name, whatever its case or outer spaces. */
export const sameName = (a: string | null | undefined, b: string | null | undefined): boolean => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** The stored value, read defensively: anything the column should not hold
 *  reads as "nothing concluded yet", never as a guess. `named` is the site's
 *  own category: a conclusion made under another name than the customer's
 *  reads as none, so the next pass concludes once under theirs. */
export function parseStoredMarket(value: unknown, named?: string | null): StoredMarketWithChange {
  if (!isRecord(value)) return { ...EMPTY_STORED_MARKET, lastChange: null };
  const categoryOverridden = value.categoryOverridden === true && (named === undefined || !sameName(named, ""));
  const current = conclusionOf(value.current);
  return {
    current: categoryOverridden && named !== undefined && !sameName(named, current?.category) ? null : current,
    adoptedAt: str(value.adoptedAt),
    pending: conclusionOf(value.pending),
    categoryOverridden,
    rivalsOverridden: value.rivalsOverridden === true,
    ...(briefOf(value.brief) === null ? {} : { brief: briefOf(value.brief)! }),
    // What the last pass left out and held back.
    ...(Array.isArray(value.rivalsLeftOut) ? { rivalsLeftOut: strings(value.rivalsLeftOut) } : {}),
    ...(Array.isArray(value.rivalsWaiting) ? { rivalsWaiting: strings(value.rivalsWaiting) } : {}),
    ...(str(value.rivalsMarket) === null ? {} : { rivalsMarket: str(value.rivalsMarket)! }),
    ...(areaOf(value.area) === null ? {} : { area: areaOf(value.area)! }),
    ...(str(value.rivalsCheckedAt) === null ? {} : { rivalsCheckedAt: str(value.rivalsCheckedAt)! }),
    ...(str(value.confirmedAt) === null ? {} : { confirmedAt: str(value.confirmedAt)! }),
    ...(homepageOf(value) === null ? {} : { homepage: homepageOf(value)! }),
    lastChange: changeOf(value.lastChange),
  };
}

export interface SiteMarket {
  /** Empty for a homepage whose name is not bought yet. */
  domain: string;
  /** What passes measure today; `null` where none is named, a cleared one included. */
  category: string | null;
  /** The country and language columns as stored. */
  country: string | null;
  language: string | null;
  competitors: readonly string[];
  stored: StoredMarketWithChange;
}

export async function readSiteMarket(siteId: string): Promise<SiteMarket | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("domain, category, country, language, competitors, market")
    .eq("id", siteId)
    .limit(1);
  if (error !== null) throw new Error(`readSiteMarket: ${error.message}`);
  const row = data?.[0];
  return row === undefined ? null : siteMarketOf(row);
}

/** `null` for a site whose website setup has not named yet: there is nothing it could be measured as. */
function siteMarketOf(row: Pick<Database["public"]["Tables"]["sites"]["Row"], "domain" | "category" | "country" | "language" | "competitors" | "market">): SiteMarket | null {
  const { domain, country, language } = row;
  if (domain === null && homepageOf(row.market) === null) return null;
  return { domain: domain ?? "", category: sameName(row.category, "") ? null : row.category, country, language, competitors: domainsOf(row.competitors), stored: parseStoredMarket(row.market, row.category) };
}

/** `sites.competitors` as the domains it names, in the customer's order, each once; a value that is no list reads as none. */
export function domainsOf(competitors: unknown): string[] {
  return [...new Set(strings(competitors).flatMap((entry) => registrableDomain(entry) ?? []))];
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether two reads of a site are measured as the same thing: its website, country, language, place and market. */
export function measuredAlike(a: SiteMarket, b: SiteMarket): boolean {
  const as = (one: SiteMarket) => [registrableDomain(one.domain), one.country, one.language, one.category, one.stored.categoryOverridden, one.stored.area === undefined ? null : placeText(one.stored.area.place)];
  return same(as(a), as(b));
}

/** One write of the conclusion and, where they follow it, the columns every
 *  pass measures. `read` is what a pass read before it concluded: the
 *  customer's own changes saved since then stand. Where the website, country,
 *  language, place or market, or the competitors this would write, are no longer what
 *  it read, nothing is written and the answer is false; their marks are always kept. */
export async function writeSiteMarket(
  siteId: string,
  a: { stored: StoredMarketWithChange; domain?: string; category?: string | null; locale?: Locale | null; competitors?: readonly string[] },
  read?: SiteMarket
): Promise<boolean> {
  const values: TablesUpdate<"sites"> = { market: a.stored as unknown as Json };
  if (a.domain !== undefined) {
    const held = await dbAdmin().from("sites").select("domain").eq("id", siteId).limit(1);
    if (held.error !== null || !mayMoveTo(held.data[0]?.domain ?? null, a.domain)) throw new Error("writeSiteMarket: the site may not move to this address");
  }
  if (a.domain !== undefined) values.domain = a.domain;
  if (a.category !== undefined) values.category = a.category;
  if (a.locale !== undefined) Object.assign(values, { country: a.locale?.country ?? null, language: a.locale?.language ?? null });
  if (a.competitors !== undefined) values.competitors = [...a.competitors];
  if (read === undefined) {
    const { error } = await dbAdmin().from("sites").update(values).eq("id", siteId);
    if (error !== null) throw new Error(`writeSiteMarket: ${error.message}`);
    return true;
  }
  // A save that leaves what was read as it was is kept, and the conclusion is written beside it on a second read.
  for (let tries = 0; tries < 2; tries += 1) {
    const { data, error } = await dbAdmin().from("sites").select("domain, category, country, language, competitors, market").eq("id", siteId).limit(1);
    if (error !== null) throw new Error(`writeSiteMarket: ${error.message}`);
    const row = data[0];
    const now = row === undefined ? null : siteMarketOf(row);
    if (row === undefined || now === null) return false;
    const rivalsMoved = !same(now.competitors, read.competitors) || now.stored.rivalsOverridden !== read.stored.rivalsOverridden;
    if (!measuredAlike(now, read) || (a.competitors !== undefined && rivalsMoved)) break;
    const { categoryOverridden, rivalsOverridden, homepage } = now.stored;
    const area = same(now.stored.area, read.stored.area) ? a.stored.area : now.stored.area;
    // The customer's answer stands for the market it was given for, and for no other.
    const confirmedAt = a.stored.adoptedAt === now.stored.adoptedAt ? now.stored.confirmedAt : undefined;
    // An undefined member is left out of the stored value.
    values.market = { ...a.stored, categoryOverridden, rivalsOverridden, homepage, area, confirmedAt } as unknown as Json;
    // Matched on the columns just read, so a save landing between the two calls stands as well.
    let update = dbAdmin().from("sites").update(values).eq("id", siteId).eq("competitors", JSON.stringify(row.competitors));
    for (const column of ["domain", "category", "country", "language"] as const) {
      const held = row[column];
      update = held === null ? update.is(column, null) : update.eq(column, held);
    }
    for (const key of ["area", "homepage"] as const) {
      const held = (row.market as Record<string, Json> | null)?.[key];
      update = held === undefined ? update.is(`market->${key}`, null) : update.eq(`market->${key}`, JSON.stringify(held));
    }
    const done = await update.select("id");
    if (done.error !== null) throw new Error(`writeSiteMarket: ${done.error.message}`);
    if (done.data.length > 0) return true;
  }
  console.log(JSON.stringify({ event: "site_market_changed_since_read", siteId }));
  return false;
}

/** The founder set the rivals themselves: from now on no conclusion replaces them. Never throws:
 * the founder's own answer is already saved, and a flag that could not be written must not refuse
 * it. */
export async function markRivalsOverridden(siteId: string): Promise<void> {
  try {
    const site = await readSiteMarket(siteId);
    if (site === null) return;
    // A market not yet concluded under the customer's own name is still to be shown, so only one that stands is answered.
    await writeSiteMarket(siteId, { stored: { ...site.stored, rivalsOverridden: true, ...(site.stored.current === null ? {} : { confirmedAt: new Date().toISOString() }) } });
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "market_override_unmarked",
        siteId,
        because: error instanceof Error ? error.message : String(error),
      })
    );
  }
}

/** Adds to the record as it stands: a check that stored its own part between the two calls is read once more, never undone.
 *  False, with nothing written, where `add` gives nothing or the record moved twice. */
export async function addToMarket(siteId: string, add: (row: { category: string | null; market: Json | null }) => Record<string, Json> | null): Promise<boolean> {
  for (let tries = 0; tries < 2; tries += 1) {
    const { data, error } = await dbAdmin().from("sites").select("category, market").eq("id", siteId).limit(1);
    if (error !== null) throw new Error(`addToMarket: ${error.message}`);
    const row = data[0], added = row === undefined ? null : add(row);
    if (row === undefined || added === null) return false;
    const market = row.market as Record<string, Json> | null, brief = market?.brief as Record<string, Json> | null | undefined;
    let update = dbAdmin().from("sites").update({ market: { ...market, ...added } }).eq("id", siteId);
    // The whole record is too long to match on: one of these moves with each conclusion a check stores.
    for (const [path, at] of [["market->>adoptedAt", market?.adoptedAt], ["market->>rivalsCheckedAt", market?.rivalsCheckedAt], ["market->brief->>readAt", brief?.readAt]] as const) {
      update = typeof at === "string" ? update.eq(path, at) : update.is(path, null);
    }
    for (const key of ["area", "homepage"] as const) {
      const part = market?.[key];
      update = part === undefined ? update.is(`market->${key}`, null) : update.eq(`market->${key}`, JSON.stringify(part));
    }
    const done = await update.select("id");
    if (done.error !== null) throw new Error(`addToMarket: ${done.error.message}`);
    if (done.data.length > 0) return true;
  }
  return false;
}

/** The customer's answer that we read their business right, or the correction of a part of it that no pass follows. `adoptedAt`
 * is the market they were shown; false, with nothing written, where another stands by now. */
export async function confirmMarket(siteId: string, adoptedAt?: string): Promise<boolean> {
  return addToMarket(siteId, (row) => {
    const held = parseStoredMarket(row.market, row.category);
    return held.current === null || (adoptedAt !== undefined && adoptedAt !== held.adoptedAt) ? null : { confirmedAt: new Date().toISOString() };
  });
}

/** Where the founder says they serve; empty is nationally or online. A town on the search vendor's list is kept under its name there, so no
 *  pass guesses it; the place already held stands as it is. */
export async function answeredArea(site: SiteMarket, answer: string): Promise<{ area: ServingArea; same: boolean }> {
  const place = placeOf(answer);
  const held = site.stored.area;
  if (held !== undefined && samePlace(held.place, place)) return { area: { ...held, by: "founder" }, same: true };
  const country = isCountry(site.country) ? site.country : DEFAULT_LOCALE.country;
  const town = place === null ? null : await (await import("@/lib/locale/towns")).townNamed(country, answer);
  if (town === null) return { area: { place, by: "founder" }, same: false };
  // The list's own name is the English one, which a site with English pages says: Munich, not München.
  const listed = site.language === ownLanguage(country) || site.language !== "en" ? town : { ...town, name: placeOf(town.location.replace(/\s*\(.*?\)/, ""))?.name ?? town.name };
  return { area: { place: listed, by: "founder", located: true }, same: listed.location === held?.place?.location };
}

/** The founder's or the owner's answer about where the business serves (SPEC §6). It wins over
 * anything read and no pass replaces it; empty means nationally or online, and absent writes
 * nothing. Answers what was stored. */
export async function writePlace(siteId: string, answer: string | undefined): Promise<ServingArea | null> {
  if (answer === undefined) return null;
  const site = await readSiteMarket(siteId);
  if (site === null) return null;
  const { area } = await answeredArea(site, answer);
  await writeSiteMarket(siteId, { stored: { ...site.stored, area } });
  return area;
}
