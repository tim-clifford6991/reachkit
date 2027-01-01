// BUILD §4.7 — the declared answers, the measured answers, and the saves.
//
// Three answers decide what every number in this product is a measurement of: the domain, the
// market category and the rival set. Each is stored **twice**, and the two are different facts:
//
//   *declared* — on `sites`. What setup wrote and what a save changes:
//               "what are we measuring against from now on".
//   *measured* — on the scan that produced the current report. What that
//               number was measured against, carrying its own date:
//               "what was this number measured against".
//
// **There is no pending-change record, and adding one is the mistake this module exists to
// prevent** (a landmine decision, read it before adding `sites.pending_category`, a `site_changes`
// table, or any "apply this later" queue). A pending change is the *difference* between these two
// reads and nothing else, which is why `pending.ts` is pure and why the pending state clears
// itself: the moment a pass completes, its scan is current, measured equals declared, and there is
// nothing left to drain.
//
// **A changed market, website or country leaves nothing concluded.** The
// caller starts a pass at once, and that pass concludes the market again.
//
// **This module never imports `src/lib/scan/`'s barrel.** `src/lib/scan/**`
// imports `@/lib/market`, so the reverse at node level would close a cycle;
// the one read it needs comes from `@/lib/scan/report` by file.
import { dbAdmin } from "@/lib/db";
import { siteScan } from "@/lib/scan/report";
import { websiteResolves } from "@/lib/site-address";
import type { RivalSet } from "../setup/rivals";
import { homepageOf } from "../homepage";
import type { BusinessKind } from "../kinds";
import { registrableDomain } from "../rivals/domains";
import { DEFAULT_LOCALE, isCountry, isLanguage, localeKey, type Country, type Language, type Locale, type Place } from "@/lib/locale/locales";
import { areaOf, placeOf, placeText, type ServingArea } from "@/lib/locale/place";
import { readStoredLocale } from "@/lib/locale/site";
import { answeredArea, domainsOf, markRivalsOverridden, readSiteMarket, sameName, writeSiteMarket, type SiteMarket } from "../infer/stored";

/** The answers every number is a measurement *of*; the publishing settings are not — they decide when a
 *  page goes out, not what the numbers mean. */
export type ChangeKind = "domain" | "category" | "rivals" | "country" | "language" | "place";

export interface DeclaredAnswers {
  /** Empty for a homepage whose name is not bought yet. */
  domain: string;
  /** `null` where setup has not settled one — a site can exist before its
   *  market is named, and an empty string would be a category. */
  category: string | null;
  /** The stored domains, in the customer's own order.
   *
   * **`readonly string[]`, not `RivalSet`.** `sites.competitors` is a `jsonb` array of domains and
   * carries no origin — origin is the editing type's (`addRival`/`removeRival` and the
   * suggestion-clearing at setup), not the stored answer's. Inventing an origin on read would be a
   * fact this product does not have. */
  rivals: readonly string[];
  /** Where its buyers are; absent where nothing is stored. */
  country?: Country;
  /** The language of its pages. */
  language?: Language;
  /** Where it serves and whose answer that is; absent where nothing has said. */
  area?: ServingArea;
}

export interface MeasuredAnswers {
  domain: string;
  category: string | null;
  rivals: readonly string[];
  /** The country and language it was measured in; absent for the default. */
  country?: Country;
  language?: Language;
  /** The country a guessed pass read off the site's listing and stored for the next one. */
  listingReads?: Country;
  /** The city or area it was measured in; absent for the whole country. */
  place?: Place;
  /** The date the measurement carries, the one every surface states for it. */
  at: Date;
  scanId: string;
}

export class NoSuchSiteError extends Error {
  constructor(siteId: string) {
    super(`src/lib/market/changes: no site ${siteId}`);
    this.name = "NoSuchSiteError";
  }
}

/**
 * What this site is measured against from now on.
 *
 * A site that does not exist is a throw and not an empty answer: every
 * caller here is acting for a signed-in customer on their own site, so a
 * missing row is a fault rather than a state, and an empty answer would be
 * read as "measured against nothing".
 */
export async function declaredAnswers(siteId: string): Promise<DeclaredAnswers> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("domain, category, competitors, country, language, market")
    .eq("id", siteId)
    .limit(1);
  if (error !== null) throw new Error(`declaredAnswers: ${error.message}`);
  const row = data?.[0];
  if (row === undefined || (row.domain === null && homepageOf(row.market) === null)) throw new NoSuchSiteError(siteId);
  const area = areaOf((row.market as { area?: unknown } | null)?.area);
  return {
    domain: row.domain ?? "",
    // A cleared market is none, not a market with an empty name.
    category: sameName(row.category, "") ? null : row.category,
    rivals: domainsOf(row.competitors),
    ...(isCountry(row.country) ? { country: row.country } : {}),
    ...(isLanguage(row.language) ? { language: row.language } : {}),
    ...(area === null ? {} : { area }),
  };
}

/** The site's newest finished pass with only the three report paths read here, not the whole report. */
interface CurrentScanRow {
  id: string;
  domain: string;
  category: unknown;
  rivals: unknown;
  country: unknown;
  language: unknown;
  listing: unknown;
  place: { name?: unknown; region?: unknown } | null;
  measuredAt: unknown;
  created_at: string;
}

/** The rival domains one stored report measured against — the presence
 *  card's own rows, which is where `deriveRivals` put them. */
function reportRivals(rivals: unknown): readonly string[] {
  if (!Array.isArray(rivals)) return [];
  const domains: string[] = [];
  for (const rival of rivals) {
    if (typeof rival !== "object" || rival === null) continue;
    const domain = (rival as Record<string, unknown>).domain;
    if (typeof domain === "string" && domain !== "") domains.push(domain);
  }
  return Object.freeze(domains) as readonly string[];
}

/** The date a stored report carries. The verdict's own `measuredAt` where
 *  the blob has one — that is the date every surface states for it — and
 *  the row's `created_at` otherwise, which is when the pass that wrote it
 *  began. Never `now`: a measurement's date is a stored fact. */
function measuredAtOf(at: unknown, createdAt: string): Date {
  return new Date(typeof at === "string" ? at : createdAt);
}

/**
 * What the numbers on screen right now were measured against, or `null`
 * where nothing has been measured yet.
 *
 * `null` is a real state and not a failure: a site between setup and its
 * first pass has declared answers and no measured ones, and
 * `pendingChanges` reads that as "nothing pending" rather than as three
 * changes — there is no old answer for the new one to differ from.
 */
export async function measuredAnswers(siteId: string): Promise<MeasuredAnswers | null> {
  const row = await siteScan<CurrentScanRow>(
    "id, domain, created_at, category:report->measuredCategory, rivals:report->presence->rivals, country:report->locale->country, language:report->locale->language, listing:report->locale->listingReads, place:report->locale->place, measuredAt:report->verdict->measuredAt",
    siteId
  );
  if (row === undefined) return null;
  const place = placeOf(row.place?.name, row.place?.region);
  // The category the pass measured under, as the pass recorded it
  // (`StoredReport.measuredCategory`). Not `categoryOf(market)`: that is the category the model
  // inferred from the site, and a founder measured in their own confirmed one would have that
  // difference read as a pending change forever. A report written before version 10 carries none,
  // and claims none.
  return {
    domain: row.domain,
    category: typeof row.category === "string" ? row.category : null,
    rivals: reportRivals(row.rivals),
    ...(isCountry(row.country) ? { country: row.country } : {}),
    ...(isLanguage(row.language) ? { language: row.language } : {}),
    ...(isCountry(row.listing) ? { listingReads: row.listing } : {}),
    ...(place === null ? {} : { place }),
    at: measuredAtOf(row.measuredAt, row.created_at),
    scanId: row.id,
  };
}

// ── The saves ───────────────────────────────────────────────────────────

/** Whether a save changed what the site is measured as: an unchanged answer writes nothing and marks nothing. */
export type Saved = { ok: true; changed: boolean };

/** A new address is not accepted unless the product can reach it and no other customer has it, the checks setup applies. */
export type SaveDomainResult = (Saved & { moved?: boolean }) | { ok: false; because: "unreachable" | "held" };

async function siteMarketOf(siteId: string): Promise<SiteMarket> {
  const site = await readSiteMarket(siteId);
  if (site === null) throw new NoSuchSiteError(siteId);
  return site;
}

/** The site with nothing concluded, which the next pass concludes once, under the customer's own name for the market where they gave one. */
function unconcluded(site: SiteMarket, area: ServingArea | undefined): SiteMarket["stored"] {
  const stored = { ...site.stored, current: null, pending: null };
  delete stored.area;
  return area === undefined ? stored : { ...stored, area };
}

/** Puts the website on the site and takes a waiting address along. One that has another customer, or no free address, leaves the site as it was. */
async function claimWebsite(siteId: string, site: SiteMarket, domain: string): Promise<"held" | "moved" | "stands" | "none_free"> {
  const [{ accountStore }, { keepsWebsite, putWebsiteBack, tellHeld }, { heldHost, moveWaitingHost }] = await Promise.all([import("@/lib/account/store"), import("@/lib/account/website"), import("@/lib/publish/setup/free-host")]);
  // The name of a homepage we keep is changed by us, never here.
  if (site.stored.homepage !== undefined) return "held";
  const { data, error } = await dbAdmin().from("sites").select("user_id, domain, category, country, language, competitors, market").eq("id", siteId).limit(1);
  if (error !== null || data[0] === undefined) throw new Error(`claimWebsite: could not read ${siteId}`);
  const { user_id: userId, ...was } = data[0];
  const held = await accountStore().domainHeld(domain, userId);
  if (!held.ok) throw new Error(`claimWebsite: could not read who holds the website of ${siteId}`);
  if (held.by.length > 0) return "held";
  const host = await heldHost(siteId);
  const waits = host !== null && host.hostname !== null && !host.live;
  const { area, categoryOverridden, rivalsOverridden } = site.stored;
  const stored = unconcluded(site, area?.by === "founder" ? area : undefined);
  // What was read of the old website goes; the customer's own answers are kept apart and stand.
  delete stored.brief;
  const cleared = { ...(waits && !categoryOverridden ? { category: null } : {}), ...(waits && !rivalsOverridden ? { competitors: [] } : {}) };
  let address: Awaited<ReturnType<typeof claimWebsite>> | null = null;
  try {
    // One write, so no save is left half done; and before the second look, so two customers saving one website at once see each other.
    await writeSiteMarket(siteId, { stored, domain, ...(waits ? { locale: null } : {}), ...cleared });
    const kept = await keepsWebsite({ userId, domain });
    if (kept === null) throw new Error(`claimWebsite: could not read who holds the website of ${siteId}`);
    address = kept ? await moveWaitingHost({ siteId, domain }) : "held";
    return address;
  } finally {
    if (address !== "moved" && address !== "stands") {
      // The market as the column holds it, where an undefined member is absent.
      const wrote = { domain, market: JSON.parse(JSON.stringify(stored)), ...(waits ? { country: null, language: null } : {}), ...cleared };
      if (!(await putWebsiteBack(siteId, wrote, was)) && address === "held") await tellHeld(userId, domain);
    }
  }
}

/** The website the site is measured and published under. A refused address changes nothing; the market was read off the old one.
 *  `moved` says the waiting address went along. Until the hosted address has been live once, a new website is a correction: the address moves to it, and what was read or written for the wrong one goes. */
export async function saveDomain(a: { siteId: string; domain: string }): Promise<SaveDomainResult> {
  const domain = registrableDomain(a.domain);
  if (domain === null) return { ok: false, because: "unreachable" };
  const site = await siteMarketOf(a.siteId);
  if (domain === registrableDomain(site.domain)) return { ok: true, changed: false };
  if (!(await websiteResolves(domain))) return { ok: false, because: "unreachable" };
  const address = await claimWebsite(a.siteId, site, domain);
  if (address === "held") return { ok: false, because: "held" };
  if (address === "none_free") return { ok: false, because: "unreachable" };
  const moved = address === "moved";
  // Swallowed: the new website's pass ends them again before it plans anything.
  if (moved) await (await import("@/lib/opportunities/leave-website")).leaveWebsite(a.siteId).catch((error: unknown) => console.warn(JSON.stringify({ event: "website_not_left", siteId: a.siteId, detail: String(error) })));
  return { ok: true, changed: true, moved };
}

/** The market the site is measured in. The customer's name for it stands until they change it; clearing theirs hands the market back to ReachKit,
 *  and clearing ReachKit's own changes nothing. */
export async function saveCategory(a: { siteId: string; category: string }): Promise<Saved> {
  const category = a.category.trim();
  const site = await siteMarketOf(a.siteId);
  if (sameName(category, site.category) || (category === "" && !site.stored.categoryOverridden)) return { ok: true, changed: false };
  await writeSiteMarket(
    a.siteId,
    category === ""
      ? { stored: { ...unconcluded(site, site.stored.area), categoryOverridden: false }, category: null }
      : { stored: { ...site.stored, pending: null, categoryOverridden: true }, category }
  );
  return { ok: true, changed: true };
}

/** The country and language the site is measured and written in. Its market and terms were read in the old pair. The town stands while
 *  the country does, under its name in the new language; in a new country only one the customer gave stays, to be looked up there. */
export async function saveLocale(a: { siteId: string; locale: Locale }): Promise<Saved> {
  if (localeKey((await readStoredLocale(a.siteId)) ?? DEFAULT_LOCALE) === localeKey(a.locale)) return { ok: true, changed: false };
  const site = await siteMarketOf(a.siteId);
  const { area } = site.stored;
  const place = placeOf(area?.place?.name, area?.place?.region);
  let kept: ServingArea | undefined = area?.by === "founder" ? { place, by: "founder" } : undefined;
  if (site.country === a.locale.country)
    kept = kept === undefined || place === null ? area : (await answeredArea({ ...site, language: a.locale.language, stored: unconcluded(site, undefined) }, placeText(place))).area;
  await writeSiteMarket(a.siteId, { stored: unconcluded(site, kept), locale: a.locale });
  return { ok: true, changed: true };
}

/** The city or area the site is measured in: empty is nationwide or online, and `null` no answer, which the next pass reads off the website.
 *  The market, terms and rivals concluded for the old one go. */
export async function savePlace(a: { siteId: string; place: string | null }): Promise<Saved> {
  const site = await siteMarketOf(a.siteId);
  if (a.place === null && site.stored.area === undefined) return { ok: true, changed: false };
  const answer = a.place === null ? null : await answeredArea(site, a.place);
  if (answer?.same === true) return { ok: true, changed: false };
  await writeSiteMarket(a.siteId, { stored: unconcluded(site, answer?.area) });
  return { ok: true, changed: true };
}

/** The kind of a business with no website. It goes on the market already concluded too, so the next check asks by it whether or not it reads the market again. */
export async function saveKind(a: { siteId: string; kind: BusinessKind }): Promise<Saved> {
  const { stored } = await siteMarketOf(a.siteId);
  const { current, homepage } = stored;
  if (homepage === undefined) throw new Error(`saveKind: ${a.siteId} has a website, which its kind is read from`);
  if (homepage.kind === a.kind) return { ok: true, changed: false };
  await writeSiteMarket(a.siteId, { stored: { ...stored, current: current === null ? null : { ...current, kind: a.kind }, homepage: { ...homepage, kind: a.kind } } });
  return { ok: true, changed: true };
}

/**
 * The set the site is compared against. Adding and removing are
 * `setup/rivals.ts`'s `addRival` / `removeRival`; this persists the result.
 * An empty set is saved like any other: the account goes on running with none.
 */
export async function saveRivals(a: { siteId: string; rivals: RivalSet }): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ competitors: a.rivals.map((rival) => rival.domain) }).eq("id", a.siteId);
  if (error !== null) throw new Error(`src/lib/market/changes: could not save: ${error.message}`);
  // A set the founder edited is theirs; no pass replaces it.
  await markRivalsOverridden(a.siteId);
}
