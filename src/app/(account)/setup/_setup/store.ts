// BUILD §4.3 — the writes and reads completing setup actually makes.
//
// `submit.ts` declares `SetupStore` and issue #14 supplied one honest
// fixture behind it, which recorded what it was asked to do and claimed no
// row was written. This is the implementation that does write them:
//
//   readProgress     `sites.setup_completed_at` — the one predicate every
//                    account route consults, with no second copy
//   commitSetup      `applySetupChoice()`'s destination
//                    transaction, then the stamp
//   saveStep         one step's own answer and the resume point beside it
//                    (SPEC §5, 2026-09-20, #922)
//   enqueueDeepPass  the site's first weekly pass, one keyed event on the queue
//   resolvesInDns    §6.4's resolver, through the egress seam
//
// **The provider hands this store out, since #133.** Which account a
// request belongs to is `currentSession()`'s (issue #35), which landed, so
// `POST /api/setup` resolves the founder from the session and this store
// reads and writes that founder's own rows. The two are one switch —
// `provider.ts` says why.
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { sendOnboardingMails } from "@/lib/mail/onboarding";
import { resolvesInDns } from "@/lib/egress/dns";
import { applySetupChoice } from "@/lib/publish/setup/apply";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { writePlace, writeSiteMarket } from "@/lib/market/infer/stored";
import { EMPTY_STORED_MARKET } from "@/lib/market/infer/types";
import type { SetupProgressState, SetupStepSave, SetupStore, SetupSubmission } from "../submit";
import type { SetupStepId } from "../steps";
import type { BusinessList } from "@/lib/site-profile/business/types";

interface SiteSetupRow {
  id: string;
  /** `null` until setup names it, for a purchase with no report. */
  domain: string | null;
  created_at: string;
  setup_completed_at: string | null;
}

/** The columns one row read by id answers, for the writes a step save makes
 *  against a site the session already resolved. */
const SITE_COLUMNS = "id, domain, created_at, setup_completed_at";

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

/** The same row, read by its own id — what a step save writes against, once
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

/** The address setup's first step stored; everything after that step needs one. */
async function addressOf(siteId: string): Promise<string> {
  const { domain } = await siteById(siteId);
  if (domain === null) throw new Error(`setup store: no address for site ${siteId}`);
  return domain;
}

/** One `sites` update, with the one error message every caller here uses. */
/**
 * The founder's answer to the site step's one question (SPEC §6, owner D66,
 * issue 1311): the country and language the site is measured and written
 * in. It wins over anything read. A value that is not a pair on the list
 * writes nothing.
 */
async function writeLocale(siteId: string, key: string | undefined): Promise<void> {
  const { localeFromKey } = await import("@/lib/locale/locales");
  const locale = localeFromKey(key);
  if (locale === null) return;
  const { writeSiteLocale } = await import("@/lib/locale/site");
  await writeSiteLocale(siteId, locale);
}

async function updateSite(siteId: string, values: TablesUpdate<"sites">): Promise<void> {
  const { error } = await dbAdmin().from("sites").update(values).eq("id", siteId);
  if (error) throw new Error(`setup store: writing site ${siteId}: ${error.message}`);
}

/**
 * The voice the founder confirmed or edited — two different writes into the
 * same field (SPEC.md §5, 2026-09-12). An edit goes through `saveVoiceText`,
 * which stamps `sites.voice_edited_at` so no later refresh overwrites their
 * words; confirming the summary unchanged seeds the field through
 * `adoptVoiceText`, stored but unstamped, so every weekly refresh still
 * reaches it.
 */
async function writeVoice(a: { siteId: string; domain: string; voiceText: string }): Promise<void> {
  const { adoptVoiceText, readSiteProfile, saveVoiceText } = await import("@/lib/site-profile");
  const profile = await readSiteProfile(a.domain);
  const asRead = profile?.voice?.text ?? "";
  if (a.voiceText !== asRead) {
    await saveVoiceText({ siteId: a.siteId, text: a.voiceText });
  } else {
    await adoptVoiceText({ siteId: a.siteId, domain: a.domain });
  }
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

/** Issue #783: the browser's zone, else the country's, else UTC, stored only
 *  while `sites.timezone` is null. `adoptBrowserTimezone` decides everything —
 *  the IANA check, the fallback and the write. Swallowed: the zone is the
 *  browser's, not an answer, and the first signed-in screen stores the fallback. */
async function writeTimezone(siteId: string, timezone: string | null): Promise<void> {
  try {
    const { adoptBrowserTimezone } = await import("@/lib/publish/settings");
    await adoptBrowserTimezone(siteId, timezone);
  } catch {
    // The first signed-in screen stores the fallback.
  }
}

/**
 * The destination transaction and the hostname attachment, shared by the
 * publishing step and the finish (issue 608 keeps them in this order: the
 * transaction is the one write the unique index can refuse, and it throws
 * `HostnameTakenError` with no row of this answer written).
 */
async function writeDestination(a: {
  siteId: string;
  domain: string;
  destination: SetupSubmission["destination"];
}): Promise<void> {
  const hostname = hostFor({ label: a.destination.label, domain: a.domain });

  const applied = await applySetupChoice({ siteId: a.siteId, hostname });

  // **The hostname is added to the project here, on the save** (SPEC §5).
  // Swallowed: the attachment is idempotent and the health check makes it
  // again while the host waits, so a vendor unreachable for one second costs a
  // wait, not a founder who has to answer again.
  try {
    const { checkHealth } = await import("@/lib/publish/destinations/health/check");
    await checkHealth(applied.destinationId);
  } catch {
    // The next health check attaches it.
  }
}

/**
 * The site's own address, for the screen that draws it.
 *
 * `readProgress` answers the completion predicate and a site id; §4.3's
 * market card needs the *domain*, to look up the report the account will
 * use (REQ-021 c6). Both come off the same one row, so this exposes it
 * rather than making the provider read `sites` a second time with its own
 * spelling of the query (issue #169).
 *
 * `null` where provisioning has not run, and an empty address where the
 * purchase named none: both open on an empty field, REQ-021 c7's arm.
 */
export async function siteAddressFor(
  userId: string
): Promise<{ siteId: string; domain: string } | null> {
  const site = await findSite(userId);
  return site === null ? null : { siteId: site.id, domain: site.domain ?? "" };
}

/** The columns a half-finished setup has already written, for the screen
 *  that reopens on them. Every member is what the founder themselves
 *  answered — nothing here is derived and nothing is a default. */
export interface SavedSetup {
  category: string | null;
  competitors: readonly string[];
  /** The founder's own voice text, once a voice step has stored one.
   *  `null` leaves the screen showing what the scan read. */
  voiceText: string | null;
  /** SPEC §5 (2026-09-20): the step `/setup` reopens on. `null` is a
   *  founder who has not left a step yet. */
  step: string | null;
}

/**
 * What this founder has already answered, read off their own `sites` row.
 *
 * `null` is a founder with no site row. A read that failed throws: a screen
 * opened on blanks would save them over what is stored.
 */
export async function savedSetupFor(userId: string): Promise<SavedSetup | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("category, competitors, voice_text, setup_step")
    .eq("user_id", userId)
    .limit(1);
  if (error) throw new Error(`setup store: could not read the saved answers for ${userId}: ${error.message}`);
  const row = data?.[0];
  if (row === undefined) return null;
  return {
    category: row.category,
    competitors: Object.freeze([...((row.competitors as string[] | null) ?? [])]),
    voiceText: row.voice_text,
    step: row.setup_step,
  };
}

/** The one setup predicate, never complete without an address: the gate maps the session's site row through it, as `readProgress` does. */
export function progressOf(site: Pick<SiteSetupRow, "id" | "domain" | "created_at" | "setup_completed_at">): SetupProgressState {
  return site.setup_completed_at === null || site.domain === null
    ? { complete: false, siteId: site.id, paidAt: new Date(site.created_at) }
    : { complete: true, siteId: site.id, completedAt: new Date(site.setup_completed_at) };
}

export function liveSetupStore(): SetupStore {
  return {
    resolvesInDns: (host) => resolvesInDns(host),

    /** SPEC §5's "already-taken label", asked of the rows. The unique
     *  index is what actually decides; this is the readable form of the
     *  same refusal, asked before any row of this submit is written.
     *
     *  The strict read (issue 608): a read that errors throws rather than
     *  answering "free", so a real collision is never waved through to
     *  surface as the index violation after the answers are updated. */
    async hostnameTaken(a): Promise<boolean> {
      const { hostnameTakenStrict } = await import("@/lib/publish/destinations/hosted/hostname");
      return hostnameTakenStrict({ hostname: a.hostname, exceptSiteId: a.siteId });
    },

    async readProgress(userId): Promise<SetupProgressState> {
      return progressOf(await siteFor(userId));
    },

    /** The destination, then the stamp last: the step saves already wrote every answer, and a finish that failed
     *  after the destination is finished by the next press, which reuses that row. */
    async commitSetup(a: { siteId: string; submission: SetupSubmission }): Promise<void> {
      await writeDestination({
        siteId: a.siteId,
        domain: a.submission.domain,
        destination: a.submission.destination,
      });
      await updateSite(a.siteId, {
        setup_completed_at: new Date().toISOString(),
        setup_step: null,
      });
    },

    /**
     * SPEC §5 (2026-09-20, #922) — one step's own write, and the resume
     * point beside it.
     *
     * Every arm writes what that step alone decided, and nothing else: a
     * founder who changes their address on step one and then leaves has
     * their address stored and their destination untouched. `resumeAt` is
     * written in the same call as the answer, so a `/setup` reopened in a
     * new tab can never land on a step whose answer was not saved.
     *
     * **An answer that did not store throws**, so the step stays on screen
     * with everything typed, and pressing again writes all of it.
     *
     * Check's business lists write the customer's decisions over the profile
     * they were shown (#970), into the same `site_profile_edits` row
     * Settings › Your business writes — so a correction made here is there,
     * and one made there is here. It invents no storage of its own: this
     * arm hands the lists to `saveChosenLists` and that module does the
     * rest.
     */
    async saveStep(a: {
      siteId: string;
      save: SetupStepSave;
      resumeAt: SetupStepId | null;
    }): Promise<void> {
      if (a.save.step === "site") {
        const was = (await siteById(a.siteId)).domain;
        if (was !== a.save.domain) {
          // The write Settings makes for a new address: what was read off the old one goes with it, and here the market and competitors shown for it too.
          await writeSiteMarket(a.siteId, { stored: { ...EMPTY_STORED_MARKET, lastChange: null }, domain: a.save.domain, category: null, competitors: [] });
          await forgetDescription(a.siteId);
        }
        if (a.save.category !== undefined) await writeMarket(a.siteId, { category: a.save.category });
        await writeLocale(a.siteId, a.save.locale);
        await writePlace(a.siteId, a.save.place);
      } else {
        // Check: each section to the row its own step wrote before.
        await writeMarket(a.siteId, { category: a.save.category, competitors: a.save.competitors });
        const domain = await addressOf(a.siteId);
        const { saveChosenLists } = await import("@/lib/site-profile/business/confirmed");
        await saveChosenLists({
          siteId: a.siteId,
          domain,
          chosen: a.save.lists,
          ...(a.save.job === undefined ? {} : { job: a.save.job }),
          ...(a.save.answers === undefined ? {} : { answers: a.save.answers }),
        });
        await writeVoice({ siteId: a.siteId, domain, voiceText: a.save.voiceText });
        await writeTimezone(a.siteId, a.save.timezone);
      }

      // Last, and unconditionally: the resume point moves only once the
      // step's own answer is on disk.
      await updateSite(a.siteId, { setup_step: a.resumeAt });
    },

    /** Queues the site's first weekly pass, keyed on the site and its address, so a second send starts no second pass. */
    async enqueueDeepPass(siteId: string): Promise<void> {
      await (await import("@/jobs/weekly-refresh")).sendFirstPass({ siteId, domain: await addressOf(siteId) });
    },
    enqueueFirstDraft: async (siteId) => (await import("@/jobs/draft-generate")).sendFirstDraft({ siteId }),
    sendOnboardingMails: (siteId) => sendOnboardingMails(siteId),
  };
}

/**
 * An answer setup saves is the founder's override only where they changed
 * what the step showed. An answer the site already held leaves its mark as it
 * is. ReachKit's own is its stored conclusion, or before one exists the free
 * report's market and the rivals it chose; what the founder accepted then is
 * kept, so saving it again after the pass has concluded is no override and
 * never writes over the conclusion. A market corrected on the free report is
 * theirs. The answer and its mark are one write, so neither is stored alone.
 */
async function writeMarket(siteId: string, answer: { category: string; competitors?: readonly string[] }): Promise<void> {
  const { readSiteMarket } = await import("@/lib/market/infer/stored");
  const before = await readSiteMarket(siteId);
  if (before === null) throw new Error(`setup store: no site ${siteId}`);
  const { current, accepted } = before.stored;
  const { readReportFor } = await import("./provider");
  const report = await readReportFor(before.domain);
  const { initialSetupState } = await import("@/lib/market/setup/state");
  const given = initialSetupState({ domain: before.domain, report });
  const is = (category: string | null | undefined): boolean => category?.trim().toLowerCase() === answer.category.trim().toLowerCase();
  const reports = current === null && given.market.state === "inferred" && is(given.market.category);
  const ours = is(current?.category) || is(accepted?.category) || reports;
  const categoryOverridden = report?.corrected !== undefined || (is(before.category) ? before.stored.categoryOverridden : !ours);
  let stored = { ...before.stored, categoryOverridden };
  let competitors = answer.competitors;
  if (answer.competitors !== undefined) {
    const [{ setupRivalsOverridden }, { rivalsFor }] = await Promise.all([
      import("@/lib/market/infer/stability"),
      import("./rivals"),
    ]);
    const free = reports ? await rivalsFor({ siteId, state: given, report, spend: null, at: new Date() }) : null;
    const chosen = free?.chosen === true ? (free.candidates ?? []) : [];
    const changedFrom = (concluded: readonly string[]): boolean =>
      setupRivalsOverridden({ marked: before.stored.rivalsOverridden, shown: before.competitors, concluded, answer: answer.competitors ?? [] });
    const asAccepted = accepted?.rivals !== undefined && !before.stored.rivalsOverridden && !changedFrom(accepted.rivals);
    const rivalsOverridden = !asAccepted && changedFrom(current === null ? chosen : current.rivals.map((rival) => rival.domain));
    if (asAccepted && current !== null) competitors = before.competitors;
    stored = {
      ...stored,
      rivalsOverridden,
      ...(current === null ? { accepted: { ...(categoryOverridden ? {} : { category: answer.category }), ...(rivalsOverridden ? {} : { rivals: [...answer.competitors] }) } } : {}),
    };
  }
  const category = current !== null && !categoryOverridden ? current.category : answer.category;
  await writeSiteMarket(siteId, { stored, category, ...(competitors === undefined ? {} : { competitors }) });
}
