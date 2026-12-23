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
import type { FounderAnswers } from "@/lib/site-profile/knowledge/types";
import { dbAdmin } from "@/lib/db";
import { sendOnboardingMails } from "@/lib/mail/onboarding";
import { resolvesInDns } from "@/lib/egress/dns";
import { applySetupChoice } from "@/lib/publish/setup/apply";
import { hostFor } from "@/lib/publish/destinations/hosted/label";
import { writePlace } from "@/lib/market/infer/stored";
import type { SetupProgressState, SetupStepSave, SetupStore, SetupSubmission } from "../submit";
import type { SetupStepId } from "../steps";
import type { BusinessList } from "@/lib/site-profile/business/types";

/** The generated `Database` type carries none of the `sites.setup_*`
 *  columns this issue's own migration adds — the same narrow cast
 *  `src/lib/scan/deep/release.ts` documents. */
interface SiteSetupRow {
  id: string;
  domain: string;
  created_at: string;
  setup_completed_at: string | null;
}

/** The columns one row read by id answers, for the writes a step save makes
 *  against a site the session already resolved. */
const SITE_COLUMNS = "id, domain, created_at, setup_completed_at";

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}
interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  update(values: Record<string, unknown>): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  limit(n: number): MinimalQuery<T>;
}
interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

function untyped(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

async function siteFor(userId: string): Promise<SiteSetupRow> {
  const { data, error } = await untyped()
    .from<SiteSetupRow>("sites")
    .select(SITE_COLUMNS)
    .eq("user_id", userId)
    .limit(1);
  if (error) throw new Error(`setup store: could not read the site for ${userId}: ${error.message}`);
  const row = data?.[0];
  if (row === undefined) {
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
  const { data, error } = await untyped()
    .from<SiteSetupRow>("sites")
    .select(SITE_COLUMNS)
    .eq("id", siteId)
    .limit(1);
  if (error) throw new Error(`setup store: could not read site ${siteId}: ${error.message}`);
  const row = data?.[0];
  if (row === undefined) throw new Error(`setup store: no site ${siteId}`);
  return row;
}

/** One `sites` update, with the one error message every caller here uses. */
/**
 * The founder's answer to the site step's one question (SPEC §6, owner D66,
 * issue 1311): the country and language the site is measured and written
 * in. It wins over anything read. A value that is not a pair on the list
 * writes nothing, and so does a write that fails: the pass then reads the
 * site itself, and no founder is refused their other answers for it.
 */
async function writeLocale(siteId: string, key: string | undefined): Promise<void> {
  const { localeFromKey } = await import("@/lib/locale/locales");
  const locale = localeFromKey(key);
  if (locale === null) return;
  try {
    const { writeSiteLocale } = await import("@/lib/locale/site");
    await writeSiteLocale(siteId, locale);
  } catch (error) {
    console.warn(JSON.stringify({ event: "setup_locale_unwritten", siteId, detail: String(error) }));
  }
}

async function updateSite(siteId: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await untyped().from<SiteSetupRow>("sites").update(values).eq("id", siteId);
  if (error) throw new Error(`setup store: writing site ${siteId}: ${error.message}`);
}

/**
 * The voice the founder confirmed or edited — two different writes into the
 * same field (SPEC.md §5, 2026-09-12). An edit goes through `saveVoiceText`,
 * which stamps `sites.voice_edited_at` so no later refresh overwrites their
 * words; confirming the summary unchanged seeds the field through
 * `adoptVoiceText`, stored but unstamped, so every weekly refresh still
 * reaches it.
 *
 * Never throws: a voice that did not store is the next refresh's or
 * Settings' to fix, and never a founder's to answer again.
 */
async function writeVoice(a: { siteId: string; domain: string; voiceText: string }): Promise<void> {
  try {
    const { adoptVoiceText, readSiteProfile, saveVoiceText } = await import("@/lib/site-profile");
    const profile = await readSiteProfile(a.domain);
    const asRead = profile?.voice?.text ?? "";
    if (a.voiceText !== asRead) {
      await saveVoiceText({ siteId: a.siteId, text: a.voiceText });
    } else {
      await adoptVoiceText({ siteId: a.siteId, domain: a.domain });
    }
  } catch {
    // See the note above: swallowed on purpose.
  }
}

/**
 * The lists step two left, and its *What you do* (#1038), as decisions
 * over the reading it drew (#970). `saveChosenLists` reads the profile, the market and the standing
 * decisions and writes the row whole.
 *
 * **Never throws**, for the reason `writeVoice` above does not: a founder
 * must not be held on a step by a substrate that blinked, and since #970
 * the very same lists are editable in Settings › Your business, so a
 * correction that did not store is one screen away rather than gone. The
 * failure is logged as its own line, the shape `recordStage` logs its own
 * failed write with, so a deployment losing these can be seen losing them.
 */
async function writeBusinessLists(a: {
  siteId: string;
  domain: string;
  lists: Readonly<Partial<Record<BusinessList, readonly string[]>>>;
  job: string | undefined;
  answers: FounderAnswers | undefined;
}): Promise<void> {
  try {
    const { saveChosenLists } = await import("@/lib/site-profile/business/confirmed");
    await saveChosenLists({
      siteId: a.siteId,
      domain: a.domain,
      chosen: a.lists,
      ...(a.job === undefined ? {} : { job: a.job }),
      ...(a.answers === undefined ? {} : { answers: a.answers }),
    });
  } catch (error) {
    console.log(
      JSON.stringify({ event: "setup_business_not_saved", siteId: a.siteId, detail: String(error) })
    );
  }
}

/** A new address is another business to describe: the old one's corrections, answers and voice are not carried onto it.
 *  Swallowed for `writeVoice`'s reason, and logged so a deployment keeping them can be seen keeping them. */
async function forgetDescription(siteId: string): Promise<void> {
  try {
    const [{ writeBusinessEdits }, { BUSINESS_LISTS, NO_EDITS }] = await Promise.all([
      import("@/lib/site-profile/business/edits"),
      import("@/lib/site-profile/business/types"),
    ]);
    const seen = Object.fromEntries(BUSINESS_LISTS.map((list) => [list, []])) as Record<BusinessList, readonly string[]>;
    await writeBusinessEdits({ siteId, edits: NO_EDITS, seen });
    await updateSite(siteId, { voice_text: null, voice_edited_at: null });
  } catch (error) {
    console.log(JSON.stringify({ event: "setup_description_kept", siteId, detail: String(error) }));
  }
}

/** Issue #783: the browser's zone, else the country's, else UTC, stored only
 *  while `sites.timezone` is null. `adoptBrowserTimezone` decides everything —
 *  the IANA check, the fallback and the write. Swallowed for `writeVoice`'s
 *  reason; the first signed-in screen stores the fallback. */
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
 * `null` where provisioning has not run — the screen then opens with an
 * empty address field, which is REQ-021 c7's arm, rather than throwing a
 * founder off their own setup page.
 */
export async function siteAddressFor(
  userId: string
): Promise<{ siteId: string; domain: string } | null> {
  try {
    const site = await siteFor(userId);
    return { siteId: site.id, domain: site.domain };
  } catch {
    return null;
  }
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

interface SavedSetupRow {
  category: string | null;
  competitors: string[] | null;
  voice_text: string | null;
  setup_step: string | null;
}

/**
 * What this founder has already answered, read off their own `sites` row.
 *
 * `null` where nothing could be read — a founder with no site row, or a
 * deployment whose `sites` table predates the `setup_step` column. The
 * screen then opens on its first step with nothing pre-filled, which is
 * where a founder who has answered nothing belongs, so the failure costs a
 * re-answer rather than a broken screen.
 */
export async function savedSetupFor(userId: string): Promise<SavedSetup | null> {
  try {
    const { data, error } = await untyped()
      .from<SavedSetupRow>("sites")
      .select("category, competitors, voice_text, setup_step")
      .eq("user_id", userId)
      .limit(1);
    if (error) return null;
    const row = data?.[0];
    if (row === undefined) return null;
    return {
      category: row.category,
      competitors: Object.freeze([...(row.competitors ?? [])]),
      voiceText: row.voice_text,
      step: row.setup_step,
    };
  } catch {
    return null;
  }
}

/** The one setup predicate: the gate maps the session's site row through it, as `readProgress` does. */
export function progressOf(site: Pick<SiteSetupRow, "id" | "created_at" | "setup_completed_at">): SetupProgressState {
  return site.setup_completed_at === null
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
        await updateSite(a.siteId, { domain: a.save.domain });
        if (was !== a.save.domain) await forgetDescription(a.siteId);
        if (a.save.category !== undefined) {
          const before = await heldBefore(a.siteId);
          await updateSite(a.siteId, { category: a.save.category });
          await markSetupOverride(a.siteId, before, { category: a.save.category });
        }
        await writeLocale(a.siteId, a.save.locale);
        await writePlace(a.siteId, a.save.place);
      } else {
        // Check: each section to the row its own step wrote before.
        const before = await heldBefore(a.siteId);
        await updateSite(a.siteId, { category: a.save.category, competitors: [...a.save.competitors] });
        await markSetupOverride(a.siteId, before, { category: a.save.category, competitors: a.save.competitors });
        const site = await siteById(a.siteId);
        await writeBusinessLists({
          siteId: a.siteId,
          domain: site.domain,
          lists: a.save.lists,
          job: a.save.job,
          answers: a.save.answers,
        });
        await writeVoice({ siteId: a.siteId, domain: site.domain, voiceText: a.save.voiceText });
        await writeTimezone(a.siteId, a.save.timezone);
      }

      // Last, and unconditionally: the resume point moves only once the
      // step's own answer is on disk.
      await updateSite(a.siteId, { setup_step: a.resumeAt });
    },

    /** Queues the site's first weekly pass, keyed on the site and its address, so a second send starts no second pass. */
    async enqueueDeepPass(siteId: string): Promise<void> {
      const site = await untyped()
        .from<SiteSetupRow>("sites")
        .select(SITE_COLUMNS)
        .eq("id", siteId)
        .limit(1);
      if (site.error) throw new Error(`enqueueDeepPass: ${site.error.message}`);
      const row = site.data?.[0];
      if (row === undefined) throw new Error(`enqueueDeepPass: no site ${siteId}`);

      await (await import("@/jobs/weekly-refresh")).sendFirstPass({ siteId, domain: row.domain });
    },
    enqueueFirstDraft: async (siteId) => (await import("@/jobs/draft-generate")).sendFirstDraft({ siteId }),
    sendOnboardingMails: (siteId) => sendOnboardingMails(siteId),
  };
}

type SiteMarket = NonNullable<Awaited<ReturnType<typeof import("@/lib/market/infer/stored").readSiteMarket>>>;

/** The market and rivals the site holds before a save: what the step showed.
 *  `null` where they could not be read. */
async function heldBefore(siteId: string): Promise<SiteMarket | null> {
  try {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    return await readSiteMarket(siteId);
  } catch {
    return null;
  }
}

/**
 * An answer setup saves is the founder's override only where they changed
 * what the step showed. An answer the site already held leaves its mark as it
 * is. ReachKit's own is its stored conclusion, or before one exists the free
 * report's market and the rivals it chose; what the founder accepted then is
 * kept, so saving it again after the pass has concluded is no override and
 * never writes over the conclusion. A market corrected on the free report is
 * theirs. Fails soft: a missed flag leaves the conclusion in charge.
 */
async function markSetupOverride(
  siteId: string,
  before: SiteMarket | null,
  answer: { category: string; competitors?: readonly string[] }
): Promise<void> {
  try {
    const { readSiteMarket, writeSiteMarket } = await import("@/lib/market/infer/stored");
    const site = await readSiteMarket(siteId);
    if (site === null || before === null) return;
    const { current, accepted } = site.stored;
    const { readReportFor } = await import("./provider");
    const report = await readReportFor(site.domain);
    const { initialSetupState } = await import("@/lib/market/setup/state");
    const given = initialSetupState({ domain: site.domain, report });
    const is = (category: string | null | undefined): boolean => category?.trim().toLowerCase() === answer.category.trim().toLowerCase();
    const reports = current === null && given.market.state === "inferred" && is(given.market.category);
    const ours = is(current?.category) || is(accepted?.category) || reports;
    const categoryOverridden = report?.corrected !== undefined || (is(before.category) ? before.stored.categoryOverridden : !ours);
    let stored = { ...site.stored, categoryOverridden };
    let competitors: readonly string[] | undefined;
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
    const category = current !== null && !categoryOverridden ? current.category : undefined;
    await writeSiteMarket(siteId, { stored, ...(category === undefined ? {} : { category }), ...(competitors === undefined ? {} : { competitors }) });
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "setup_override_unmarked",
        siteId,
        because: error instanceof Error ? error.message : String(error),
      })
    );
  }
}
