// BUILD §4.3 — the reads the setup screens make, of the signed-in founder's own rows.
//
// `currentSession()` directly, not `requireAppAccount()`: that redirects a session with no finished site to `/setup`,
// which here is a loop. `React.cache` makes each one read per request.
import { cache } from "react";
import { redirect } from "next/navigation";
import { euros } from "@/lib/account/offer/launch";
import { placeText } from "@/lib/locale/place";
import type { StoredReport } from "@/lib/scan/report";
import { liveSetupStore, siteAddressFor } from "./store";
import type { PassProgress } from "./progress";
import type { SetupStore } from "../submit";
import type { OnboardingStage } from "@/lib/scan/deep/progress";

/** The signed-in founder, or §4.3's refusal. `src/middleware.ts` has already refused a request
 * carrying no cookie at all, so the `null` arm is the forged, expired or ended one — answered the
 * way every other account surface answers it, with no sentence about whether an account or a
 * payment exists. */
const currentFounder = cache(async function currentFounder(): Promise<{
  userId: string;
  siteId: string;
  domain: string;
  homepage: boolean;
}> {
  const { currentSession } = await import("@/lib/account/identity");
  const session = await currentSession();
  if (session === null) redirect("/signin");

  const address = await siteAddressFor(session.userId);
  // Provisioning creates the site row from the payment (§13), so a founder who reached `/setup` has
  // one. Where it is somehow absent the screen opens on an empty address field rather than throwing
  // them off their own setup page.
  return {
    userId: session.userId,
    siteId: address?.siteId ?? "",
    domain: address?.domain ?? "",
    homepage: address?.homepage === true,
  };
});

/** Whether setup asks about the business, never about a website: it has none. */
export const setsUpHomepage = async (): Promise<boolean> => (await currentFounder()).homepage;

/** What Site opens on, and the offer lines beside it. */
export interface SetupScreenModel {
  /** The website the account holds; empty for a purchase that named none. */
  domain: string;
  /** The website they paid for, where another account holds it; `null` for none, and where that is unread. */
  held: string | null;
  /** Whether the profile read for it kept the site's own logo. */
  hasLogo: boolean;
  /** The country and language, as `localeKey` spells it: the site's stored pair, else the reading; empty where nothing says. */
  locale: string;
  /** The city or area it serves, as stored or read; empty for nationwide or online, `null` where nothing says. */
  place: string | null;
  /** The page the account was bought from; `null` for none. */
  freePage: { title: string; first: boolean } | null;
  /** The buyer's launch price, their founder place, and whether they started just after the last went. */
  launchPrice: string | null;
  founderPlace: number | null;
  late: boolean;
}

export const readSetupScreen = cache(async function readSetupScreen(): Promise<SetupScreenModel> {
  const founder = await currentFounder();
  // A failed read draws no launch line, and no logo.
  const [plan, profile, locale, place, freePage, websiteHeld] = await Promise.all([
    import("@/lib/account/billing").then(({ planOfUser }) => planOfUser(founder.userId)).catch(() => null),
    founder.domain === "" ? null : import("@/lib/site-profile").then(({ readSiteProfile }) => readSiteProfile(founder.domain)).catch(() => null),
    localeFor(founder),
    placeFor(founder),
    readFreePage(),
    import("@/lib/account/website").then(({ websiteHeldByAnother }) => websiteHeldByAnother(founder)).catch(() => null),
  ]);
  const launched = plan?.launch === true ? plan : null;
  // Keyed by the place, never the clock; until the webhook has written it, no place line is drawn.
  const held = await import("@/lib/account/offer/places").then(({ founderPlaceOf }) => founderPlaceOf(founder.userId, launched?.startedAt ?? null)).catch(() => null);
  return {
    domain: founder.domain,
    held: websiteHeld,
    hasLogo: profile?.hasLogo === true,
    locale,
    place,
    freePage,
    launchPrice: launched === null ? null : euros(launched.cents),
    founderPlace: held?.place?.place ?? null,
    late: held?.late === true,
  };
});

/** The free page the signed-in account brings, and whether it is settled that it goes live first; `null` for none, and where that is unread. */
export async function readFreePage(): Promise<{ title: string; first: boolean } | null> {
  const { siteId, domain } = await currentFounder(), bought = await freePageFor(domain);
  return bought === null ? null : import("@/lib/free-page/live").then((live) => live.pageToCome(siteId, bought)).catch(() => null);
}

/** The site's publish time as "4:00 PM", for the week Connect promises; an unread row is `null`, never a guess. */
export async function publishTimeOf(siteId: string): Promise<string | null> {
  if (siteId === "") return null;
  const [{ readPublishingSettings }, { clockTime }] = await Promise.all([
    import("@/lib/publish/settings"),
    import("../../app/calendar/dates"),
  ]);
  return readPublishingSettings(siteId)
    .then((settings) => clockTime(settings.publishTime))
    .catch(() => null);
}

/** The pass's step, for the status line. */
export async function passFor(siteId: string): Promise<{ stage: OnboardingStage | null; startedAt: string | null }> {
  if (siteId === "") return { stage: null, startedAt: null };
  const progress = await readPassProgress();
  return {
    stage: progress.running ? progress.stage : null,
    // ISO instants sort as text, so the first is when the pass began.
    startedAt: progress.running ? (Object.values(progress.enteredAt ?? {}).sort()[0] ?? null) : null,
  };
}

/**
 * The site the signed-in founder is setting up, or `""` where provisioning has not written the row
 * yet.
 *
 * Exported for the Connect step's checks, which take no site id from the
 * request. It is the same
 * `currentFounder` read every other setup surface makes, request-cached,
 * and it states nothing else about the account.
 */
export const readSetupSiteId = cache(async function readSetupSiteId(): Promise<string> {
  return (await currentFounder()).siteId;
});

/**
 * The deep pass's current state. One arm carries which step is running;
 * the other carries that it ended, degraded or not. Neither carries a
 * time.
 *
 * The engine behind this is `passProgressFor(siteId)`: it reads the founder's recorded stage and
 * the release latch, and the read itself is what latches the ten-minute deadline — there is no
 * scheduled job in that path. It takes a `siteId`, which the session now supplies.
 *
 * **The read is what latches the deadline, so it is made once per request**
 * — `cache` is load-bearing here and not only an optimisation: the waiting
 * screen and anything beside it asking twice must not latch twice.
 *
 * A founder with no site row has no pass to report on: the screen shows
 * the pass as not running rather than latching a deadline against a site
 * that does not exist.
 */
export const readPassProgress = cache(async function readPassProgress(): Promise<PassProgress> {
  const founder = await currentFounder();
  if (founder.siteId === "") return { running: false, degraded: false };
  const { passProgressFor } = await import("@/lib/scan/deep/progress");
  return passProgressFor(founder.siteId);
});

/** The writes completing setup makes; the route holds no knowledge of which implementation it got. */
export function setupStore(): SetupStore {
  return liveSetupStore();
}

/**
 * The country and language read for `domain` (SPEC §6), as `localeKey` spells it: what the site's own scan or free page
 * was read in, else the country its address names. Empty where nothing says: a guess is never shown as read, nor saved.
 */
export async function readLocaleFor(domain: string): Promise<string> {
  if (domain === "") return "";
  const [{ localeKey, measuredPair }, { readLocale }] = await Promise.all([import("@/lib/locale/locales"), import("@/lib/locale/read")]);
  const report = await storedReportFor(domain);
  if (report?.locale !== undefined) return localeKey((await import("@/lib/scan/report")).localeOfReport(report));
  const page = await freePageFor(domain);
  if (page !== null) return localeKey(measuredPair(page.page.business.country));
  const fromAddress = readLocale({ domain, html: null });
  return fromAddress.basis === "default" ? "" : localeKey(fromAddress.locale);
}

/** The locale the founder's site already holds, else the reading. */
async function localeFor(founder: { siteId: string; domain: string }): Promise<string> {
  const { localeKey } = await import("@/lib/locale/locales");
  if (founder.siteId !== "") {
    const { readStoredLocale } = await import("@/lib/locale/site");
    const stored = await readStoredLocale(founder.siteId);
    if (stored !== null) return localeKey(stored);
  }
  return readLocaleFor(founder.domain);
}

/**
 * The city or area setup's second question opens on for `domain` (SPEC §6): what its home page
 * states of itself as a local business, as its own scan read it. Empty where the scan read none,
 * which says nothing either way. No fetch and no vendor call.
 */
export async function readPlaceFor(domain: string): Promise<string> {
  if (domain === "") return "";
  const report = await storedReportFor(domain).catch(() => null);
  const stated = report?.statedPlace;
  return stated === undefined ? ((report === null ? await freePageFor(domain) : null)?.page.business.town ?? "") : placeText(stated);
}

/** The place the founder's site already holds — their own answer, or what
 *  a pass read — else the reading of its home page. */
async function placeFor(founder: { siteId: string; domain: string }): Promise<string | null> {
  if (founder.siteId !== "") {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const area = (await readSiteMarket(founder.siteId))?.stored.area;
    if (area !== undefined) return placeText(area.place);
  }
  return (await readPlaceFor(founder.domain)) || null;
}

/** What the site's own report, else its free page, says of its market. */
export async function readReportFor(domain: string): Promise<{ category: string | null; corrected: boolean; rivals: readonly string[] } | null> {
  const report = await storedReportFor(domain);
  if (report === null) {
    const bought = await freePageFor(domain);
    return bought === null ? null : { category: bought.page.business.category, corrected: false, rivals: [] };
  }
  const { categoryOf } = await import("@/lib/scan/sections");
  // A correction's pass measures under the founder's words and stores them here; the profile's own reading may differ.
  const corrected = report.correctionState === "used" ? report.measuredCategory : null;
  return {
    category: corrected ?? categoryOf(report.market),
    corrected: corrected !== null,
    rivals: (report.presence?.rivals ?? []).map((rival) => rival.domain),
  };
}

/** The free page the signed-in account was bought from, while `domain` is still its website; once a request.
 *  Fails soft: setup then asks what it would have filled in. */
const freePageFor = cache(async (domain: string) => {
  try {
    const { siteId, domain: own } = await currentFounder();
    return domain === "" || domain !== own ? null : await (await import("@/lib/free-page/live")).boughtPage(siteId);
  } catch {
    return null;
  }
});

/** One read of the stored report per request. A read that fails is `null`, never a thrown screen. */
const storedReportFor = cache(async function storedReportFor(
  domain: string,
): Promise<StoredReport | null> {
  try {
    const { readCurrentReport } = await import("@/lib/scan/report");
    return await readCurrentReport(domain);
  } catch {
    return null;
  }
});
