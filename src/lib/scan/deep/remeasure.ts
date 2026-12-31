// A changed market is measured again now, one change a week; a later one waits for Monday.
// No second pipeline: a re-measure is the site's first weekly pass again on a fresh claimed row; this file decides, claims and sends.
// The rate is read from `scans` rows, not a counter that could drift from the passes it started.
import type { AccessCause } from "@/lib/account/billing";
import { REMEASURE, TIMING } from "@/lib/config/constants";
import { dbAdmin, type Database } from "@/lib/db";
import { DEFAULT_LOCALE, isCountry, ownLanguage } from "@/lib/locale/locales";
import type { SiteMarket } from "@/lib/market/infer/stored";
import { parseDomain } from "../domain";
import { STAGES } from "../stages";
import { finishScanLeftRunning } from "../stuck";
import { DAY_MS } from "../weekly/week";

const MS_PER_MINUTE = 60_000;

export type RemeasureStart =
  | { started: true; scanId: string }
  /** The site has no paid access, so nothing is measured; `cause` is what the screen states. */
  | { started: false; because: "no_access"; cause: Exclude<AccessCause, "active"> }
  /** A pass for this site is still under way; the founder's loader says so. */
  | { started: false; because: "running" }
  /** A change was already checked inside `REMEASURE.changeDays`; Monday's pass measures this one. */
  | { started: false; because: "weekly_limit" };

type PassRow = Pick<Database["public"]["Tables"]["scans"]["Row"], "id" | "status" | "created_at" | "stopped_reason" | "remeasure_of">;

/** Postgres's unique violation, as PostgREST hands it back. */
const UNIQUE_VIOLATION = "23505";

/** The site's deep passes claimed after `since`, or all of them. */
async function passesSince(siteId: string, since: Date = new Date(0)): Promise<PassRow[]> {
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("id, status, created_at, stopped_reason, remeasure_of")
    .eq("site_id", siteId)
    .eq("tier", "deep")
    .gt("created_at", since.toISOString());
  if (error) throw new Error(`remeasure: could not read the site's passes: ${error.message}`);
  return data ?? [];
}

/** The site's newest deep pass, the address it was for, its status and why it stopped; `null` where it has had none. */
export async function latestPass(siteId: string): Promise<{ id: string; domain: string; status: string; stopped_reason: string | null } | null> {
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("id, domain, status, stopped_reason")
    .eq("site_id", siteId)
    .eq("tier", "deep")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`remeasure: could not read the site's newest pass: ${error.message}`);
  return data?.[0] ?? null;
}

/** A pass claimed inside the hold that has not ended. */
function underWay(rows: readonly PassRow[], now: Date): boolean {
  const since = now.getTime() - REMEASURE.runningHoldMin * MS_PER_MINUTE;
  return rows.some((row) => row.status === "running" && Date.parse(row.created_at) > since);
}

/**
 * Whether a pass measured again now is under way for this site, after
 * `after` — the founder's release, so the onboarding pass itself is never
 * read as one. The progress read asks this for a released founder.
 */
export async function remeasureUnderWay(siteId: string, after: Date, now: Date = new Date()): Promise<boolean> {
  const hold = new Date(now.getTime() - REMEASURE.runningHoldMin * MS_PER_MINUTE);
  const since = after.getTime() > hold.getTime() ? after : hold;
  return underWay(await passesSince(siteId, since), now);
}

/** Whether a change was already checked inside `REMEASURE.changeDays`. A failed pass, the site's first setup and the repeat of a pass cut short are no change's check. */
function changeChecked(rows: readonly PassRow[], now: Date): boolean {
  const stood = rows.filter((row) => row.status !== "failed").sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
  const since = now.getTime() - REMEASURE.changeDays * DAY_MS;
  return stood.slice(1).some((row) => Date.parse(row.created_at) > since && !rows.some((of) => of.id === row.remeasure_of && cutShort(of)));
}

/** Whether this site may start a pass now: its paid access first, then the week's one change unless the pass is `owed`, then a pass under way. */
async function remeasureAllowed(siteId: string, now: Date, owed: boolean): Promise<RemeasureStart | null> {
  const { accessCause } = await import("@/lib/account/billing");
  const cause = await accessCause(siteId);
  if (cause !== "active") return { started: false, because: "no_access", cause };
  const rows = await passesSince(siteId);
  if (!owed && changeChecked(rows, now)) return { started: false, because: "weekly_limit" };
  if (underWay(rows, now)) return { started: false, because: "running" };
  return null;
}

/** Claims a fresh `running` deep row before anything is spent and answers its id; a new id per press, so the event keyed on it starts exactly this pass.
 *  Written here so the screens this is sent from reach no vendor client. `remeasureOf` makes two deliveries of one tick race on
 *  `scans_one_remeasure_per_pass`: the loser gets `null` and spends nothing. */
async function claimFreshPass(a: {
  siteId: string;
  domain: string;
  remeasureOf?: string;
}): Promise<string | null> {
  const parsed = parseDomain(a.domain);
  if (!parsed.ok) throw new Error(`remeasure: ${parsed.problem}`);
  const scanId = crypto.randomUUID();
  const { error } = await dbAdmin()
    .from("scans")
    .insert({
      id: scanId,
      domain: parsed.domain,
      tier: "deep",
      status: "running",
      site_id: a.siteId,
      ...(a.remeasureOf === undefined ? {} : { remeasure_of: a.remeasureOf }),
    });
  if (error?.code === UNIQUE_VIOLATION) return null;
  if (error) throw new Error(`remeasure: could not claim the scan row: ${error.message}`);
  return scanId;
}

/** The stage the loader shows. A failed write is logged: the pass matters more, and its own first stage overwrites it. */
async function writeStage(siteId: string, values: { setup_stage: string | null; setup_stage_times?: Record<string, string> }): Promise<void> {
  const { error } = await dbAdmin().from("sites").update(values).eq("id", siteId);
  if (error) console.warn(JSON.stringify({ event: "setup_stage_not_recorded", siteId, stage: values.setup_stage, detail: error.message }));
}

/** Starts one paid pass now, or says why not. `category` is saved as confirmed only once the pass may start, so a refused press changes nothing.
 *  The stage is written before the event is sent so the next render shows the loader; a failed send closes the row it claimed. */
export async function startRemeasure(a: {
  siteId: string;
  domain: string;
  category?: string;
  /** The cut-short first pass this one measures again; absent for a founder's press. */
  remeasureOf?: string;
  /** A setup or a first pass still owed its measurement, which is no change of the customer's. */
  owed?: true;
  now?: Date;
}): Promise<RemeasureStart> {
  const now = a.now ?? new Date();
  const refused = await remeasureAllowed(a.siteId, now, a.owed === true);
  if (refused !== null) return refused;

  if (a.category !== undefined) {
    const { error } = await dbAdmin().from("sites").update({ category: a.category }).eq("id", a.siteId);
    if (error) throw new Error(`remeasure: could not save the category: ${error.message}`);
  }

  const scanId = await claimFreshPass(a);
  // Another delivery of the same tick claimed this pass's one re-measure first, so one is under way.
  if (scanId === null) return { started: false, because: "running" };

  await writeStage(a.siteId, { setup_stage: STAGES[0] ?? null, setup_stage_times: {} });

  try {
    const { sendAgain } = await import("@/jobs/weekly-refresh");
    await sendAgain({ scanId, siteId: a.siteId, domain: a.domain });
  } catch (error) {
    await finishScanLeftRunning(scanId).catch(() => undefined);
    await writeStage(a.siteId, { setup_stage: null });
    throw error;
  }
  return { started: true, scanId };
}

const CEILINGS: ReadonlySet<string> = new Set(["time_ceiling", "spend_ceiling"]);

type EndedPass = Pick<Database["public"]["Tables"]["scans"]["Row"], "id" | "site_id" | "domain" | "tier" | "status" | "stopped_reason" | "created_at" | "finished_at" | "remeasure_of">;

const ENDED_COLUMNS = "id, site_id, domain, tier, status, stopped_reason, created_at, finished_at, remeasure_of";

const cutShort = (row: Pick<EndedPass, "status" | "stopped_reason">): boolean => row.status === "failed" || CEILINGS.has(row.stopped_reason ?? "");

/** The pass that measures a new site first: the onboarding one, or, where the address was corrected since, the first pass made for the address given now,
 *  a re-measure counted, since one that measured it leaves a later press nothing to be owed. */
function firstPassOf(passes: readonly EndedPass[], onboarding: string, domain: string): EndedPass | undefined {
  const first = passes.find((row) => row.id === onboarding);
  const corrected = passes.filter((row) => row.tier === "deep" && row.domain === domain && row.domain !== first?.domain);
  return corrected.sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at))[0] ?? first;
}

/** Whether `pass` is still owed its one re-measure among its site's passes: it is no re-measure itself, it fell short, none was started for it, none begun since
 *  measured the site or is running, and, where spend stopped it, the UTC day has rolled over, since what was left may not pay for one. */
function owed(pass: EndedPass, passes: readonly EndedPass[], now: Date): boolean {
  if (pass.remeasure_of != null || !cutShort(pass) || passes.some((row) => row.remeasure_of === pass.id || (!cutShort(row) && Date.parse(row.created_at) > Date.parse(pass.created_at)))) return false;
  return pass.stopped_reason !== "spend_ceiling" || pass.finished_at === null || Math.floor(Date.parse(pass.finished_at) / DAY_MS) < Math.floor(now.getTime() / DAY_MS);
}

/** A first pass a ceiling stopped, or that failed, measured again once: keyed on it (`scans_one_remeasure_per_pass`), so a second
 *  delivery starts none. `null` where it is owed none, or none yet. */
export async function remeasureCutShort(a: { siteId: string; domain: string; scanId: string; now?: Date }): Promise<RemeasureStart | null> {
  const now = a.now ?? new Date();
  const { data, error } = await dbAdmin().from("scans").select(ENDED_COLUMNS).eq("site_id", a.siteId);
  if (error) throw new Error(`remeasure: could not read ${a.scanId}: ${error.message}`);
  const { onboardingPassId } = await import("../pass/row");
  const pass = firstPassOf(data ?? [], await onboardingPassId(a.siteId), a.domain);
  if (pass?.id !== a.scanId || !owed(pass, data ?? [], now)) return null;
  return startRemeasure({ siteId: a.siteId, domain: a.domain, remeasureOf: a.scanId, owed: true, now });
}

/** The deep passes of sites set up inside the last week (past it, their Monday measures them) that no run will finish or measure
 *  again: one left `running` past the bound a pass ends within, as a dead run or the kill switch leaves it, and a first pass owed
 *  its re-measure that long after it ended. */
export async function passesOwed(now: Date): Promise<readonly string[]> {
  const bound = now.getTime() - TIMING.weeklyPassEndsWithinS * 1000;
  const sites = await dbAdmin()
    .from("sites")
    .select("id, domain")
    .gt("setup_completed_at", new Date(now.getTime() - 7 * DAY_MS).toISOString())
    .lt("setup_completed_at", new Date(bound).toISOString());
  if (sites.error) throw new Error(`remeasure: could not read the new sites: ${sites.error.message}`);
  const siteIds = (sites.data ?? []).map((site) => site.id);
  if (siteIds.length === 0) return [];
  const passes = await dbAdmin().from("scans").select(ENDED_COLUMNS).in("site_id", siteIds);
  if (passes.error) throw new Error(`remeasure: could not read the new sites' passes: ${passes.error.message}`);
  const { onboardingPassId } = await import("../pass/row");
  const due: string[] = [];
  for (const { id: siteId, domain } of sites.data ?? []) {
    const held = (passes.data ?? []).filter((row) => row.site_id === siteId), first = firstPassOf(held, await onboardingPassId(siteId), domain ?? "");
    due.push(...held.filter((row) => row.tier === "deep" && (row.status === "running" ? Date.parse(row.created_at) < bound : row.id === first?.id && Date.parse(row.finished_at ?? row.created_at) < bound && owed(row, held, now))).map((row) => row.id));
  }
  return due;
}

/** Ends one of them where it is still `running`, and measures a first pass again, once. */
export async function pickUpPass(scanId: string, now: Date = new Date()): Promise<void> {
  const { data, error } = await dbAdmin().from("scans").select("site_id, status").eq("id", scanId).limit(1);
  if (error) throw new Error(`remeasure: could not read ${scanId}: ${error.message}`);
  const row = data?.[0], siteId = row?.site_id;
  // A pass that ended itself since it was read keeps its report, and the next tick judges it as ended.
  if (siteId == null || (row?.status === "running" && !(await finishScanLeftRunning(scanId)).finished)) return;
  const site = await dbAdmin().from("sites").select("domain").eq("id", siteId).limit(1);
  if (site.error) throw new Error(`remeasure: could not read the site of ${scanId}: ${site.error.message}`);
  const domain = site.data?.[0]?.domain;
  // An address no public suffix lists has nothing to measure, now or on a retry.
  if (domain == null || !parseDomain(domain).ok) return;
  const start = await remeasureCutShort({ siteId, domain, scanId, now });
  if (start?.started === true) console.log(JSON.stringify({ event: "first_pass_remeasured", siteId, start }));
}

/** A change the customer saved while this pass ran was refused a check of its own and is not measured, so one starts now for the site
 *  as it stands: once a pass (`scans_one_remeasure_per_pass`), inside the week's one. One spend stopped starts none here:
 *  the maintenance tick (`passesOwed`) measures it on a later day. `before` is the site as the pass found it. */
export async function remeasureChanged(a: { siteId: string; scanId: string; before: SiteMarket | null }): Promise<RemeasureStart | null> {
  const { measuredAlike, readSiteMarket, sameName } = await import("@/lib/market/infer/stored");
  const now = await readSiteMarket(a.siteId);
  if (a.before === null || now === null) return null;
  const { oneScan } = await import("../report");
  const pass = await oneScan<{ stopped_reason: string | null; category: string | null; country: string | null; language: string | null; listing: string | null }>(
    "stopped_reason, category:report->>measuredCategory, country:report->locale->>country, language:report->locale->>language, listing:report->locale->>listingReads", "id", a.scanId);
  // A name the customer gave since is still unmeasured, though a later step of this pass may have concluded a market under it.
  const renamed = now.stored.categoryOverridden && ![a.before.category, pass?.category].some((name) => sameName(name, now.category));
  if (now.stored.current !== null && !renamed) return null;
  // A pass stores the country and language it read for a site that had none; that is no change of the customer's. A report naming none was measured in the default.
  const listing = pass?.listing;
  const own = a.before.country === null && (now.country === null || (now.country === (pass?.country ?? DEFAULT_LOCALE.country) && now.language === (pass?.language ?? now.language)) ||
    (isCountry(listing) && now.country === listing && now.language === ownLanguage(listing)));
  const before = own ? { ...a.before, country: now.country, language: now.language } : a.before;
  if (measuredAlike(now, before) || pass?.stopped_reason === "spend_ceiling") return null;
  return startRemeasure({ siteId: a.siteId, domain: now.domain, remeasureOf: a.scanId });
}
