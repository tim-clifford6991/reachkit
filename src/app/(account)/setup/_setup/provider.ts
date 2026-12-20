// BUILD §4.3 — the reads the setup screens make.
//
// The typed seam every `/setup` surface calls, and nothing else. What it
// reads behind the type is the signed-in founder's own rows (issue #169);
// #133 had already made the *writes* live, and a screen drawn from a
// fixture in front of a store that writes real rows is the half-wired
// state this finishes.
//
// **Which account, and why not `requireAppAccount()`.** The session's own
// user id, through `currentSession()` directly. The `/app` surfaces use
// `_session/account.ts`, which redirects a session with no site to
// `/setup` — on the setup screen itself that is a loop, and setup is
// precisely where a founder who has no finished site belongs. So this
// file asks for the account and nothing more, and answers §4.3's refusal
// only for the one case that is really a refusal: no session at all.
//
// **No fixture branch here, deliberately.** The `/app` surfaces keep one
// for the reserved `example.com` account; setup cannot key on a domain,
// because the domain is the thing being set. #133 made the store live for
// every founder and this follows it: the fixture stays for the suites that
// drive `assembleSetup` and `completeSetup` directly.
//
// `React.cache` is what makes it one read per request even though the page
// and the form each ask.
import { cache } from "react";
import { redirect } from "next/navigation";
import { euros } from "@/lib/account/offer/launch";
import { assembleSetup, type SetupFacts, type SetupQuestions, type SetupScreenModel } from "./facts";
import type { StoredReport } from "@/lib/scan/report";
import { liveSetupStore, savedSetupFor, siteAddressFor } from "./store";
import type { PassProgress } from "./progress";
import type { SetupStore } from "../submit";
import type { ReportFacts } from "@/lib/market/setup/state";
import type { ConfirmedReadings } from "@/lib/site-profile/business/confirmed";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import { setupChannelName } from "@/lib/scan/deep/channel";

/** The signed-in founder, or §4.3's refusal. `src/middleware.ts` has
 *  already refused a request carrying no cookie at all, so the `null` arm
 *  is the forged, expired or ended one — answered the way every other
 *  account surface answers it, with no sentence about whether an account
 *  or a payment exists (REQ-020 c5). */
const currentFounder = cache(async function currentFounder(): Promise<{
  userId: string;
  siteId: string;
  domain: string;
}> {
  const { currentSession } = await import("@/lib/account/identity");
  const session = await currentSession();
  if (session === null) redirect("/signin");

  const address = await siteAddressFor(session.userId);
  // Provisioning creates the site row from the payment (§13), so a founder
  // who reached `/setup` has one. Where it is somehow absent the screen
  // opens on REQ-021 c7's arm — an empty address field — rather than
  // throwing them off their own setup page.
  return {
    userId: session.userId,
    siteId: address?.siteId ?? "",
    domain: address?.domain ?? "",
  };
});

/**
 * §4.3's screen, for the founder who is signed in.
 *
 * `measured` is REQ-021 c6 versus c7: the completed report for the address
 * this account will use, or `null` for a purchase with no report behind it
 * — in which case the address field is empty and nothing is pre-filled.
 *
 * **`concluded` is what ReachKit already concluded for the site** (D28,
 * #1185), read from `sites.market` — no vendor call, no model call, nothing
 * written while a page renders. Where nothing is concluded yet the rivals
 * card opens seeking and `POST /api/setup/rivals` concludes, once the
 * founder has given an address.
 */
/** The offer lines on setup: the buyer's launch price, their founder place, and whether they started just after the last went. */
export type SetupOffer = { launchPrice: string | null; founderPlace: number | null; late: boolean };

export const readSetupScreen = cache(async function readSetupScreen(): Promise<SetupScreenModel & SetupOffer & { publishTime: string | null }> {
  const founder = await currentFounder();
  // Started first and never awaited alone, so the price read adds no wait; a failed read draws no launch line.
  const holding = import("@/lib/account/billing").then(({ planOfUser }) => planOfUser(founder.userId)).catch(() => null);
  // The site row's own address is held even where no report is: it came
  // from provisioning, never from the payment (REQ-021 c7).
  const measured = founder.domain === "" ? null : { domain: founder.domain, report: await readReportFor(founder.domain) };
  const questions = measured === null ? null : await readQuestionsFor(founder.domain);
  // D28 (#1185): what ReachKit already concluded for this site, with its
  // reasons — read, never bought again on a reload. Where it has concluded
  // nothing yet the card opens seeking, and the route concludes.
  const concluded = await concludedFor(founder.siteId);

  // SPEC §5 and §7 (2026-09-20, #970): the three readings step two's lists
  // are made of, through the one reader Settings › Your business goes
  // through. What the scan read is keyed by the domain — the free scan that
  // built it had no account behind it — and the customer's own decisions
  // are keyed by the site, which is what keeps one account's corrections
  // out of a stranger's report. Each part fails soft on its own.
  const business = await readConfirmedBusiness(founder);

  const model = assembleSetup({
    measured,
    concluded,
    questions,
    profile: business.profile,
    market: business.market,
    edits: business.edits,
    // The record's value: this site's own under the deployment's edge, never a fixture value in production.
    cnameTarget: await (await import("@/lib/publish/destinations/hosted/hostname")).siteEdgeOf(founder.siteId),
    // SPEC §5 (2026-09-20, #922): the answers this founder already gave and
    // the step they left, so `/setup` reopens where they stopped.
    saved: await savedSetupFor(founder.userId),
    locale: await localeFor(founder),
    place: await placeFor(founder),
    // SPEC §5 (2026-09-20, #923): the pass's step as the server knows it,
    // and the channel the browser may watch for the next one. Reading it
    // here is what makes the status line open on a fact rather than on a
    // spinner. `readPassProgress` is request-cached, and its read is what
    // latches the release deadline — asking here and asking again for the
    // waiting screen latches once, which is the property that cache exists
    // for.
    ...(await passFor(founder.siteId)),
  });
  const plan = await holding;
  const launched = plan?.launch === true ? plan : null;
  // Keyed by the place, never the clock; until the webhook has written it, no place line is drawn.
  const held = await import("@/lib/account/offer/places").then(({ founderPlaceOf }) => founderPlaceOf(founder.userId, launched?.startedAt ?? null)).catch(() => null);
  return {
    ...model,
    launchPrice: launched === null ? null : euros(launched.cents),
    founderPlace: held?.place?.place ?? null,
    late: held?.late === true,
    publishTime: await publishTimeOf(founder.siteId),
  };
});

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

/**
 * The pass's step and this founder's channel, for the status line (#923).
 *
 * A founder with no site row has neither: no pass to name a step of, and no
 * channel to watch. The line is then not drawn, rather than drawn empty.
 */
async function passFor(
  siteId: string
): Promise<{ passStage: OnboardingStage | null; passChannel: string | null; passStartedAt: string | null }> {
  if (siteId === "") return { passStage: null, passChannel: null, passStartedAt: null };
  const progress = await readPassProgress();
  return {
    passStage: progress.running ? progress.stage : null,
    // ISO instants sort as text, so the first is when the pass began.
    passStartedAt: progress.running ? (Object.values(progress.enteredAt ?? {}).sort()[0] ?? null) : null,
    // `setupChannelName`'s, not a second spelling: the publish, the token
    // and this screen all read the one template, and a name spelled twice
    // is a subscription that watches a channel nothing publishes to.
    passChannel: setupChannelName(siteId),
  };
}

/**
 * The confirmed business profile's three readings, for this founder (#970).
 *
 * **Imported at the call**, like every other read this file makes: the
 * reader reaches `@/lib/db`, which parses every environment binding the
 * moment it is evaluated, and merely rendering `/setup` must not need a
 * database to be reachable.
 *
 * A read that fails is `null` inside it — the step then shows what the
 * other readings carry — never a screen the founder cannot get past. The
 * profile is a thing the product read *about* them; nothing they must
 * answer.
 */
async function readConfirmedBusiness(founder: {
  siteId: string;
  domain: string;
}): Promise<ConfirmedReadings> {
  try {
    const { readConfirmedBusiness: read } = await import(
      "@/lib/site-profile/business/confirmed"
    );
    return await read(founder);
  } catch {
    const { NO_EDITS } = await import("@/lib/site-profile/business/types");
    // `editsRead: false` — nothing was read at all (#927). This screen draws
    // the crawl's reading either way; the flag exists for the writer, which
    // must not write from an uncorrected profile.
    const { NO_KNOWLEDGE } = await import("@/lib/site-profile/knowledge/types");
    return { profile: null, market: null, edits: NO_EDITS, knowledge: NO_KNOWLEDGE, editsRead: false };
  }
}

/**
 * The site the signed-in founder is setting up, or `""` where provisioning
 * has not written the row yet (#923).
 *
 * Exported so the realtime route can mint a token for *this* founder's
 * channel without taking a site id from the request. It is the same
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
 * The engine behind this is `passProgressFor(siteId)` (issue #36): it
 * reads the founder's recorded stage and the release latch, and the read
 * itself is what latches the ten-minute deadline — there is no scheduled
 * job in that path. It takes a `siteId`, which the session now supplies
 * (issue #169).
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

/**
 * The writes completing setup makes. The route handler holds no knowledge
 * of which implementation it got.
 *
 * **This is the live store, since #133.** `liveSetupStore()` (issue #36)
 * writes the rows: the three answers, `applySetupChoice()`'s
 * mode-and-destination transaction, the `setup_completed_at` stamp and the
 * `scan/run` event at tier `deep`. It reads and writes **one account's**
 * rows, which is why it waited on issue #35 — and `currentSession()` has
 * landed, so `POST /api/setup` now hands it the session's own user id
 * rather than a fixture one. The two halves are one switch: a live store
 * behind a fixture account would read rows for an account that does not
 * exist and throw on the first submit, and a session behind a fixture
 * store would record a real founder's three answers nowhere. Nothing in
 * `submit.ts` changed for either.
 *
 * `fixtureSetupStore()` stays where it is — it is what `submit.test.ts`
 * and the route suite drive `completeSetup` with, and a store that never
 * ships is not a stand-in for one that does.
 */
export function setupStore(): SetupStore {
  return liveSetupStore();
}

/**
 * The completed report the product holds for one address, projected to the
 * facts the market and rivals cards need (REQ-026 c1 versus c3).
 *
 * **Live since #169.** `readCurrentReport(domain)` landed with #25 and
 * `StoredReport` carries `scanId` and `category` directly; the rival names
 * come off the presence card, which is where `deriveRivals` put them in
 * score order.
 *
 * The projection is deliberate and stays one — `ReportFacts` is not
 * `StoredReport`, for the cycle reason `src/lib/market/setup/state.ts`'s
 * header gives. The rivals the site's own pages name ride along from the
 * market's profile, as free suggestions (issue 838).
 *
 * **A report with no category is still the report**, with `category:
 * null`: the address it measured is shown as measured, and the market card
 * opens empty for the founder to fill (REQ-026 c1 versus c3).
 *
 * It reads on every render of the address the founder is typing against,
 * and that is what makes REQ-026 c6 true rather than only tested: change
 * the address away from a measured one and the market card goes empty,
 * change it back and the inferred card returns. A read that fails is
 * `null` — the empty card — never a screen the founder cannot get past.
 */
/**
 * The country and language setup's one question opens on for `domain`
 * (SPEC §6, owner D66, issue 1311), as the key the form carries: what the
 * site's own scan measured it in, else what its address alone says. No
 * fetch and no vendor call; a read that fails is the address's own reading.
 */
export async function readLocaleFor(domain: string): Promise<string> {
  const { localeKey } = await import("@/lib/locale/locales");
  const { readLocale } = await import("@/lib/locale/read");
  const fromAddress = readLocale({ domain, html: null }).locale;
  if (domain === "") return localeKey(fromAddress);
  const report = await storedReportFor(domain).catch(() => null);
  if (report === null || report.locale === undefined) return localeKey(fromAddress);
  const { localeOfReport } = await import("@/lib/scan/report");
  return localeKey(localeOfReport(report));
}

/** The locale the founder's site already holds, else the reading. */
async function localeFor(founder: { siteId: string; domain: string }): Promise<string> {
  const { localeKey } = await import("@/lib/locale/locales");
  if (founder.siteId !== "") {
    const { readStoredLocale } = await import("@/lib/locale/site");
    const stored = await readStoredLocale(founder.siteId).catch(() => null);
    if (stored !== null) return localeKey(stored);
  }
  return readLocaleFor(founder.domain);
}

/**
 * The city or area setup's second question opens on for `domain` (SPEC §6,
 * owner D67, issue 1318): what its home page states of itself as a local
 * business, as its own scan read it. Empty where the scan read none, which
 * says nothing either way. No fetch and no vendor call.
 */
export async function readPlaceFor(domain: string): Promise<string> {
  if (domain === "") return "";
  const report = await storedReportFor(domain).catch(() => null);
  const stated = report?.statedPlace;
  return stated === undefined ? "" : stated.region === undefined ? stated.name : `${stated.name}, ${stated.region}`;
}

/** The place the founder's site already holds — their own answer, or what
 *  a pass read — else the reading of its home page. */
async function placeFor(founder: { siteId: string; domain: string }): Promise<string> {
  if (founder.siteId !== "") {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const area = (await readSiteMarket(founder.siteId).catch(() => null))?.stored.area;
    if (area !== undefined) return area.place === null ? "" : area.place.region === undefined ? area.place.name : `${area.place.name}, ${area.place.region}`;
  }
  return readPlaceFor(founder.domain);
}

export async function readReportFor(domain: string): Promise<ReportFacts | null> {
  const report = await storedReportFor(domain);
  if (report === null) return null;
  // #103: the category has one home — the market the profile inferred —
  // and `categoryOf` is its one derivation.
  const { categoryOf } = await import("@/lib/scan/sections");
  return {
    scanId: report.scanId,
    category: categoryOf(report.market),
    rivals: (report.presence?.rivals ?? []).map((rival) => rival.domain),
    namedRivals: report.market.kind === "unmeasured" ? [] : report.market.value.profile.namedRivals,
    // A correction's pass measures under the founder's words and stores them here; the profile's own reading may differ.
    ...(report.correctionState === "used" && report.measuredCategory !== null ? { corrected: report.measuredCategory } : {}),
  };
}

/**
 * SPEC §5's twelve questions, read-only beside the market they were
 * phrased for: the stored report's own projection of them, and the scan
 * they came from, so the screen shows them only while the market card is
 * still that scan's. `null` where the report phrased none.
 */
async function readQuestionsFor(domain: string): Promise<SetupQuestions | null> {
  const report = await storedReportFor(domain);
  const rows = report?.aiAnswers?.rows ?? [];
  if (report === null || rows.length === 0) return null;
  const [{ derivableMarket }, { proofOf }] = await Promise.all([import("@/lib/market/questions/rederive"), import("@/lib/opportunities/winnability/bars")]);
  return {
    scanId: report.scanId,
    items: rows.map((row) => row.question),
    derivable:
      report.market.kind === "unmeasured"
        ? null
        : derivableMarket({
            ...report.market.value,
            // The readings the pass selected under; an unmeasured count is the cold-start 0.
            ownRanked: report.ownRanked.kind === "unmeasured" ? 0 : report.ownRanked.value,
            proven: proofOf(report),
          }),
  };
}

/** One read of the stored report per request, shared by the market card
 *  and its questions. A read that fails is `null`, never a thrown screen. */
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

/** The market and rivals stored for this site, as setup shows them. Fails
 *  soft: a read that raised opens the card seeking, as no conclusion does. */
async function concludedFor(siteId: string): Promise<SetupFacts["concluded"]> {
  if (siteId === "") return null;
  try {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const current = (await readSiteMarket(siteId))?.stored.current ?? null;
    if (current === null || current.rivals.length === 0) return null;
    return {
      category: current.category,
      reason: current.categoryReason,
      rivals: current.rivals.map((rival) => ({ domain: rival.domain, reason: rival.reason })),
    };
  } catch {
    return null;
  }
}
