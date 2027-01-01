// BUILD §4.3 — the writes and reads completing setup actually makes: `submit.ts` declares `SetupStore`, and this is it.
// Which account a request belongs to is `currentSession()`'s; this store reads and writes that founder's own rows.
import { accountStore } from "@/lib/account/store";
import { keepsWebsite, putWebsiteBack, tellHeld } from "@/lib/account/website";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { sendOnboardingMails } from "@/lib/mail/onboarding";
import { websiteResolves } from "@/lib/site-address";
import { applySetupChoice } from "@/lib/publish/setup/apply";
import { attach, heldHost } from "@/lib/publish/setup/free-host";
import type { Locale } from "@/lib/locale/locales";
import { shownPlace } from "@/lib/locale/place";
import type { BusinessKind } from "@/lib/market/kinds";
import { answeredArea, parseStoredMarket, readSiteMarket, writePlace, writeSiteMarket } from "@/lib/market/infer/stored";
import { EMPTY_STORED_MARKET } from "@/lib/market/infer/types";
import { homepageOf } from "@/lib/market/homepage";
import { BATTERY } from "@/lib/config/constants";
import type { SetupProgressState, SetupStore, SetupSubmission } from "../submit";
import type { BusinessList } from "@/lib/site-profile/business/types";

interface SiteSetupRow {
  id: string;
  /** `null` until setup names it, for a purchase with no report. */
  domain: string | null;
  created_at: string;
  setup_completed_at: string | null;
  homepage?: unknown;
}

const SITE_COLUMNS = "id, domain, created_at, setup_completed_at, homepage:market->homepage";

/** The founder's site row, or `null` where provisioning has not written it; a read that failed throws, so it never reads as no site. */
async function findSite(userId: string): Promise<SiteSetupRow | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select(SITE_COLUMNS)
    .eq("user_id", userId)
    .limit(1);
  if (error) throw new Error(`setup store: could not read the site for ${userId}: ${error.message}`);
  return data?.[0] ?? null;
}

async function siteFor(userId: string): Promise<SiteSetupRow> {
  const row = await findSite(userId);
  if (row === null) {
    // Provisioning creates the site row from the payment (§13), so a
    // founder who reached `/setup` has one. Throwing rather than
    // inventing: a store that created a site here would be a second
    // provisioning path, and the first one is the one with the payment
    // behind it.
    throw new Error(`setup store: no site for ${userId} — provisioning has not run`);
  }
  return row;
}

/** The same row, read by its own id — what the finish writes against, once
 *  `readProgress` has resolved the site from the session. */
async function siteById(siteId: string): Promise<SiteSetupRow> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select(SITE_COLUMNS)
    .eq("id", siteId)
    .limit(1);
  if (error) throw new Error(`setup store: could not read site ${siteId}: ${error.message}`);
  const row = data?.[0];
  if (row === undefined) throw new Error(`setup store: no site ${siteId}`);
  return row;
}

/** The address setup stored; the pass needs one. */
async function addressOf(siteId: string): Promise<string> {
  const { domain } = await siteById(siteId);
  if (domain === null) throw new Error(`setup store: no address for site ${siteId}`);
  return domain;
}

async function updateSite(siteId: string, values: TablesUpdate<"sites">): Promise<void> {
  const { error } = await dbAdmin().from("sites").update(values).eq("id", siteId);
  if (error) throw new Error(`setup store: writing site ${siteId}: ${error.message}`);
}

/** A new address is another business to describe: the old one's corrections, answers and voice are not carried onto it.
 *  Swallowed, since the address itself is saved, and logged so a deployment keeping them can be seen keeping them. */
async function forgetDescription(siteId: string): Promise<void> {
  try {
    const [{ writeBusinessEdits }, { BUSINESS_LISTS, NO_EDITS }] = await Promise.all([
      import("@/lib/site-profile/business/edits"),
      import("@/lib/site-profile/business/types"),
    ]);
    const seen = {} as Record<BusinessList, readonly string[]>;
    for (const list of BUSINESS_LISTS) seen[list] = [];
    await writeBusinessEdits({ siteId, edits: NO_EDITS, seen });
    await updateSite(siteId, { voice_text: null, voice_edited_at: null });
  } catch (error) {
    console.log(JSON.stringify({ event: "setup_description_kept", siteId, detail: String(error) }));
  }
}

/** The browser's zone, else the country's, else UTC, stored only while `sites.timezone` is null.
 * `adoptBrowserTimezone` decides everything — the IANA check, the fallback and the write.
 * Swallowed: the zone is the browser's, not an answer, and the first signed-in screen stores the
 * fallback. */
async function writeTimezone(siteId: string, timezone: string | null): Promise<void> {
  try {
    const { adoptBrowserTimezone } = await import("@/lib/publish/settings");
    await adoptBrowserTimezone(siteId, timezone);
  } catch {
    // The first signed-in screen stores the fallback.
  }
}

/** The website; the same address again clears nothing. */
async function moveTo(siteId: string, domain: string): Promise<void> {
  if ((await siteById(siteId)).domain === domain) return;
  // The write Settings makes for a new address: what was read off the old one goes with it, and here the country, market and competitors shown for it too, in the one write.
  await writeSiteMarket(siteId, { stored: { ...EMPTY_STORED_MARKET, lastChange: null }, domain, category: null, competitors: [], locale: null });
  await forgetDescription(siteId);
}

/** The website, its country and place, and what its report already says of its market. */
async function writeSite(siteId: string, a: SetupSubmission): Promise<void> {
  await moveTo(siteId, a.domain);
  // Before the country and market below, which its page may say.
  await (await import("@/lib/free-page/live")).adoptPage(siteId, a.domain);
  await writeLocale(siteId, { domain: a.domain, asked: a.locale });
  await writePlace(siteId, a.place);
  await adoptReport(siteId, a.domain);
  await writeTimezone(siteId, a.timezone);
}

/** The founder's country and language (SPEC §6), else what is read of a new address. Where nothing is read, none is stored: the first pass reads the home page. */
async function writeLocale(siteId: string, a: { domain: string; asked: string | undefined }): Promise<void> {
  const [{ localeFromKey }, { readStoredLocale, writeSiteLocale }] = await Promise.all([import("@/lib/locale/locales"), import("@/lib/locale/site")]);
  let locale = localeFromKey(a.asked);
  if (locale === null && (await readStoredLocale(siteId)) === null) locale = localeFromKey(await (await import("./provider")).readLocaleFor(a.domain));
  if (locale !== null) await writeSiteLocale(siteId, locale);
}

/** The market and competitors the site's own report found, for a site that holds none: the first pass concludes them again.
 *  A market corrected on the free report is the founder's, and stands. */
async function adoptReport(siteId: string, domain: string): Promise<void> {
  const site = await readSiteMarket(siteId);
  if (site === null || site.category !== null) return;
  const report = await (await import("./provider")).readReportFor(domain);
  if (report === null || report.category === null) return;
  await writeSiteMarket(siteId, {
    stored: { ...site.stored, categoryOverridden: report.corrected },
    category: report.category,
    ...(site.competitors.length > 0 ? {} : { competitors: report.rivals.slice(0, BATTERY.COMPETITORS_MAX) }),
  });
}

/**
 * The site's own address, for the screen that draws it.
 *
 * `readProgress` answers the completion predicate and a site id; §4.3's market card needs the
 * *domain*, to look up the report the account will use. Both come off the same one row, so this
 * exposes it rather than making the provider read `sites` a second time with its own spelling of
 * the query.
 *
 * `null` where provisioning has not run, and an empty address where the purchase named none: both
 * open on an empty field.
 */
export async function siteAddressFor(
  userId: string
): Promise<{ siteId: string; domain: string; homepage: boolean } | null> {
  const site = await findSite(userId);
  return site === null ? null : { siteId: site.id, domain: site.domain ?? "", homepage: homepageOf(site) !== null };
}

export interface HomepageAnswers {
  name: string;
  kind: BusinessKind;
  locale: Locale;
  /** Empty is nationwide or online; `null` is no answer. */
  place: string | null;
  timezone: string | null;
}

/** What setup asks of a business with no website, then the stamp: no address, no crawl and no pass, which waits for its name. */
export async function commitHomepage(siteId: string, a: HomepageAnswers): Promise<void> {
  const [{ readBusinessEdits, writeBusinessEdits }, { BUSINESS_LISTS }] = await Promise.all([import("@/lib/site-profile/business/edits"), import("@/lib/site-profile/business/types")]);
  const { data, error } = await dbAdmin().from("sites").select("market").eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`setup store: could not read the market of ${siteId}: ${error.message}`);
  const stored = parseStoredMarket(data[0]?.market);
  const site = { domain: "", category: null, country: a.locale.country, language: a.locale.language, competitors: [], stored };
  const area = a.place === null ? undefined : (await answeredArea(site, a.place)).area;
  const edits = await readBusinessEdits(siteId);
  const seen = Object.fromEntries(BUSINESS_LISTS.map((list) => [list, edits.seen[list] ?? []])) as Record<BusinessList, readonly string[]>;
  await writeBusinessEdits({ siteId, seen, edits: { ...edits, own: { ...edits.own, name: a.name, ...(area?.place == null ? {} : { place: shownPlace(area.place) }) } } });
  await writeTimezone(siteId, a.timezone);
  await writeSiteMarket(siteId, { stored: { ...stored, ...(area === undefined ? {} : { area }), homepage: { ...stored.homepage, kind: a.kind } }, locale: a.locale });
  await updateSite(siteId, { setup_completed_at: new Date().toISOString(), setup_step: null });
}

/** The one setup predicate, complete without an address only for a homepage, whose name we buy after setup: the gate maps the session's site row through it, as `readProgress` does. */
export function progressOf(site: Pick<SiteSetupRow, "id" | "domain" | "created_at" | "setup_completed_at" | "homepage">): SetupProgressState {
  const homepage = homepageOf(site) !== null;
  return site.setup_completed_at === null || (site.domain === null && !homepage)
    ? { complete: false, siteId: site.id, paidAt: new Date(site.created_at) }
    : { complete: true, siteId: site.id, completedAt: new Date(site.setup_completed_at), ...(homepage ? { homepage } : {}) };
}

export function liveSetupStore(): SetupStore {
  return {
    resolvesInDns: (host) => websiteResolves(host),

    async claimWebsite({ userId, siteId, domain }): Promise<boolean> {
      // A new website clears the facts, which a homepage is written from.
      if (homepageOf(await siteById(siteId)) !== null) throw new Error(`setup store: ${siteId} is a homepage and has no website to claim`);
      const held = await accountStore().domainHeld(domain, userId);
      if (!held.ok) throw new Error(`setup store: could not read who holds the website of ${siteId}`);
      let kept: boolean | null = held.by.length === 0;
      const { domain: was } = await siteById(siteId);
      if (kept && was !== domain) {
        await moveTo(siteId, domain);
        kept = await keepsWebsite({ userId, domain });
        if (kept !== true) await putWebsiteBack(siteId, { domain }, { domain: was });
        if (kept === null) throw new Error(`setup store: could not read who holds the website of ${siteId}`);
      }
      if (!kept) await tellHeld(userId, domain);
      return kept;
    },

    async hostnameTaken(a): Promise<boolean> {
      const { hostnameTaken } = await import("@/lib/publish/destinations/hosted/hostname");
      return hostnameTaken({ hostname: a.hostname, exceptSiteId: a.siteId });
    },

    heldHost: async (siteId) => (await heldHost(siteId))?.hostname ?? null,

    async readProgress(userId): Promise<SetupProgressState> {
      return progressOf(await siteFor(userId));
    },

    /** The stamp last: a finish that failed before it is finished by the next press, which writes the same rows again. */
    async commitSetup(a): Promise<void> {
      await writeSite(a.siteId, a.submission);
      await attach((await applySetupChoice({ siteId: a.siteId, hostname: a.hostname })).destinationId);
      await updateSite(a.siteId, { setup_completed_at: new Date().toISOString(), setup_step: null });
    },

    /** Queues the site's first weekly pass, keyed on the site and its address, so a second send starts no second pass. */
    async enqueueDeepPass(siteId: string): Promise<void> {
      await (await import("@/jobs/weekly-refresh")).sendFirstPass({ siteId, domain: await addressOf(siteId) });
    },
    enqueueFirstDraft: async (siteId) => (await import("@/jobs/draft-generate")).sendFirstDraft({ siteId }),
    sendOnboardingMails: (siteId) => sendOnboardingMails(siteId),
  };
}
