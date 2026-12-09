// SPEC §7: the re-plan follows each planner deploy. The deployment carries `RK_PLANNER`, `scripts/derivation.mjs`'s fingerprint of the week-choosing code;
// finding no re-plan at it, the `scan/rescore` tick re-commits each paying site's week from its stored rows at 0¢, from the first date no draft holds
// and no daily run can have claimed, through `planWeek(from)` keeping every date whose topic the new rules still rank: it fills a date the new rules
// emptied and never reorders, since only the weekly pass re-ranks a week the customer was shown. The owner's OK of each week stands.
// Each site is dry-run first (`week_replan_dry_run`): a week dating fewer writable days than the committed one is held (`replan-held`); one dating none
// is claimed `empty` (`replan-empty`); either is reported on the tick that claims it, and the next planner retries it. The owner is mailed the old and new weeks of the sites where a date's topic changed, once a day per site. One claim per (planner, site)
// in `ops_events`; the tick runs one at a time. Before its dry run, a site's stored fit facts its pages do not say are set to none.
import { unmeasuredPartsOf } from "@/lib/scan/weekly/account";
import { reportIncident } from "@/lib/mail/ops/incident";
import { claimOpsEvent } from "@/lib/ops/events";
import { publishDateAtOrAfter } from "@/lib/publish/settings/clock";
import { planWeek } from "@/lib/opportunities/plan";
import { firstOpenDay } from "@/lib/opportunities/rank/open";
import { opportunityStore, storeScope, type OpportunityRow, type OpportunityStore } from "@/lib/opportunities/store";
import type { Evidence, PlanReason, UnreadyReason, Winnability } from "@/lib/opportunities/types";
import { fitFactsQuoted } from "@/lib/site-profile/knowledge/read";

/** Per site: its `from`, `unchanged`, `held`, `empty` or `no-week`. */
const KIND = "week_replanned";
/** The owner's mail of a site's changed week, sent; keyed by the UTC day. */
const TOLD = "week_replan_told";
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** The deployed planner; `null` where the build carried none (a test, a local run), which asks for nothing. */
export function deployedPlanner(): string | null {
  const value = process.env.RK_PLANNER;
  return value === undefined || value === "" ? null : value;
}

/** A site's clock, as the daily tick reads it. */
export interface SiteClock {
  readonly siteId: string;
  readonly timeZone: string;
  readonly publishTime: string;
  readonly vetoHours: number;
}

/** One dated or spare row of a week, as the dry run lists it. */
export interface WeekRow {
  date: string | null;
  search: string | null;
  page: "new" | "update";
  type: string;
  points: number | null;
  /** What the commit read of its research (`met`, `at_margin`, `queued`, `short`); `null` where none was read. */
  state: string | null;
}

export interface Replan {
  siteId: string;
  fingerprint: string | null;
  from: string;
  /** The committed week from `from`, as stored, whoever set it. */
  before: WeekRow[];
  after: WeekRow[];
  /** What the site's stored pass did not measure, so a degraded pass shows. */
  unmeasured: string[];
  /** Why the new week is not committed, or `null` where it may be. */
  held: string | null;
  /** Where the new week dates no day: its unready rows by reason; nothing is committed. */
  empty: Record<string, number> | null;
}

/** A named, durable piece of the tick, as `src/jobs/types.ts` states it. */
type Step = <T>(name: string, body: () => Promise<T>) => Promise<T>;
type Event = { kind: string; site_id: string | null; read: string; code: string };

/**
 * Each paying site not yet re-planned at the deployed planner: its dry run,
 * its commit where the dry run did not hold it, then its claim; then the
 * owner's mail of the weeks. `null` off production or with nothing to do.
 */
export async function replanSites(
  paying: () => Promise<readonly SiteClock[]>,
  a: { now: Date; step?: Step }
): Promise<{ replanned: string[]; held: string[]; empty: string[] } | null> {
  const fingerprint = deployedPlanner();
  if (process.env.VERCEL_ENV !== "production" || fingerprint === null) return null;
  const inStep = <T>(name: string, body: () => Promise<T>) => (a.step === undefined ? body() : a.step(`${name}-${fingerprint}`, body));
  // Read inside steps, so a replay after its own claim keeps the first invocation's view and still tells the owner.
  const sites = await inStep("replan-paying", paying);
  const day = a.now.toISOString().slice(0, 10);
  const events = await inStep("replan-events", () => eventsAt(fingerprint, day));
  const claimed = new Map(events.filter((e) => e.kind === KIND && e.code === fingerprint).map((e) => [e.site_id, e.read]));
  const toldToday = new Set(events.filter((e) => e.kind === TOLD && e.code === day).map((e) => e.site_id));
  const due = sites.filter((site) => !claimed.has(site.siteId));
  const [held, empty, replanned] = [[] as string[], [] as string[], [] as string[]];
  if (due.length === 0) return null;
  const told: Replan[] = [];
  for (const site of due) {
    const id = site.siteId;
    // A failed read or write cleans what it reached and never stops the site's re-plan; the next planner tries again.
    await inStep(`replan-fit-facts-${id}`, () => unquoteFitFacts(id).catch((error: unknown) => (console.warn(JSON.stringify({ event: "fit_facts_unread", siteId: id, errorClass: error instanceof Error ? error.name : "unknown" })), 0)));
    const plan = await inStep(`replan-dry-${id}`, () => dryReplan(id, { now: a.now, clock: site, fingerprint }));
    const state = plan === null ? "no-week" : plan.empty !== null ? "empty" : plan.held !== null ? "held" : sameWeek(plan) ? "unchanged" : plan.from;
    // Claimed only after the apply, so an apply that never ran is tried again on the next tick; a changed week's claim time is a commit the daily tick reads.
    if (plan !== null && (state === plan.from || state === "unchanged")) await inStep(`replan-apply-${id}`, () => applyReplan(id, plan.from, a.now));
    if (!(await inStep(`replan-claim-${id}`, () => claimOpsEvent(KIND, id, fingerprint, state))) || plan === null) continue;
    if (state === plan.from && !toldToday.has(id)) told.push(plan);
    (state === "empty" ? empty : state === "held" ? held : replanned).push(id);
  }
  if (told.length === 0 && due.length > 0) await inStep("replan-unchanged", async () => console.log(JSON.stringify({ event: "week_replan_unchanged", fingerprint, sites: due.length })));
  if (told.length > 0) await inStep("replan-told", () => tellOwner(told, fingerprint, day));
  return { replanned, held, empty };
}

/** Each open or queued new page's stored fit fact its page's read does not say, set to none and nothing else; 0¢, and a rerun finds none. */
export async function unquoteFitFacts(siteId: string): Promise<number> {
  const store = opportunityStore();
  const fitted = (await store.clusterable(siteId)).flatMap((row) => {
    const evidence = row.evidence as Evidence;
    return row.status !== "done" && (evidence.family === "write" || evidence.family === "earn") && evidence.fitFact?.source.kind === "page" ? [{ id: row.id, evidence }] : [];
  });
  if (fitted.length === 0) return 0;
  const quoted = await fitFactsQuoted(siteId);
  const dropped = fitted.filter(({ evidence }) => quoted(evidence.fitFact) === null);
  for (const { id, evidence } of dropped) await store.setEvidence(id, { ...evidence, fitFact: null });
  if (dropped.length > 0) console.log(JSON.stringify({ event: "fit_facts_unquoted", siteId, count: dropped.length }));
  return dropped.length;
}

/** The new week dates the same searches and pages on the same days as the committed one; the spares are not shown as days. */
const sameWeek = (plan: Replan) => {
  const keys = (week: WeekRow[]) => JSON.stringify(week.filter((row) => row.date !== null).map((row) => [row.date, row.search, row.page].join("|")).sort());
  return keys(plan.before) === keys(plan.after);
};

/** Mails the owner each site's old and new week, then marks each site told for the day. */
async function tellOwner(plans: readonly Replan[], fingerprint: string, day: string): Promise<void> {
  const db = await opsDb();
  const { data } = await db.from("sites").select("id, domain").in("id", plans.map((plan) => plan.siteId));
  const domains = new Map((data ?? []).map((row) => [row.id, row.domain]));
  const sites = plans.map((plan) => ({ ...plan, domain: domains.get(plan.siteId) ?? "unknown" }));
  if (await reportIncident({ occasion: "replan-committed", fingerprint, sites })) {
    for (const plan of plans) await db.from("ops_events").insert({ kind: TOLD, site_id: plan.siteId, read: fingerprint, code: day });
  }
}

/** Every re-plan row at this planner, and the day's mails. */
async function eventsAt(fingerprint: string, day: string): Promise<Event[]> {
  const db = await opsDb();
  const { data, error } = await db.from("ops_events").select("kind, site_id, read, code").in("code", [fingerprint, day]).in("kind", [KIND, TOLD]);
  if (error !== null) throw new Error(`replan: ${error.message}`);
  return data ?? [];
}

type Answer<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
async function opsDb() {
  return (await import("@/lib/db")).dbAdmin() as unknown as {
    from(t: "sites"): { select(c: string): { in(c: string, v: readonly string[]): Answer<{ id: string; domain: string }> } };
    from(t: "ops_events"): {
      select(c: string): { in(c: string, v: readonly string[]): { in(c: string, v: readonly string[]): Answer<Event> } };
      insert(row: object): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

/** The first date no draft holds and whose daily run has not started: its due hour is after this one. */
export async function firstUnwritten(siteId: string, now: Date, clock: SiteClock | null): Promise<string> {
  const open = new Date(firstOpenDay(await opportunityStore().draftedPages(siteId, 1), now) * DAY_MS).toISOString().slice(0, 10);
  if (clock === null) return open;
  const nextHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS + HOUR_MS;
  const settings = { mode: "autopilot" as const, vetoHours: clock.vetoHours, publishTime: clock.publishTime, timezone: clock.timeZone };
  const unclaimed = publishDateAtOrAfter(new Date(nextHour + clock.vetoHours * HOUR_MS), settings);
  return open > unclaimed ? open : unclaimed;
}

/** The week `planWeek` would commit from `from`, its readiness check and all, with nothing written; `null` for a site never committed. */
export async function dryReplan(
  siteId: string,
  a: { now: Date; from?: string; clock: SiteClock | null; fingerprint: string | null }
): Promise<Replan | null> {
  const base = opportunityStore();
  const committed = await base.plannedRows(siteId);
  // A later commit clears a drafted row's place, so only a site with neither a place nor a page was never committed.
  if (committed.length === 0 && (await base.draftedPages(siteId, 1)).length === 0) return null;
  const from = a.from ?? (await firstUnwritten(siteId, a.now, a.clock));
  const dry = dryStore(base);
  const entries = await storeScope.run(dry, () => planWeek(siteId, { now: a.now, from, keepDates: true }));
  const rows = new Map([...committed, ...(await dry.openRankable(siteId)), ...(await dry.openFixPages(siteId))].map((row) => [row.id, row]));
  const report = await base.currentReport(siteId);
  const before = committed.filter((row) => row.status === "open" && (row.planned_for == null || row.planned_for >= from));
  const plan: Replan = {
    siteId,
    fingerprint: a.fingerprint,
    from,
    before: before.map((row) => weekRow(row, row.planned_for ?? null, row.plan_reason ?? null)),
    after: entries.flatMap((entry) => {
      const row = rows.get(entry.opportunityId);
      return row === undefined ? [] : [weekRow(row, entry.plannedFor, entry.reason)];
    }),
    unmeasured: report === null ? ["report"] : [...unmeasuredPartsOf(report)],
    held: null,
    empty: null,
  };
  // A day counts as kept only where its row is one the day's select can take, as `pageForDay` reads it.
  // A committed twin the new rules refuse is no day kept, so dropping it never holds the week.
  const twins = new Set([...(entries.rejected.live_twin?.ids ?? []), ...(entries.rejected.same_topic?.ids ?? [])]);
  const count = (week: [string | null, OpportunityRow | undefined][]) => {
    const dated = week.filter(([date]) => date !== null);
    return { dated: dated.length, writable: dated.filter(([, row]) => row?.status === "open" && row.ready && !twins.has(row.id)).length };
  };
  const days = {
    before: count(before.map((row) => [row.planned_for ?? null, rows.get(row.id) ?? row])),
    after: count(entries.map((entry) => [entry.plannedFor, rows.get(entry.opportunityId)])),
  };
  if (days.after.dated === 0) {
    plan.empty = {};
    for (const id of entries.rejected.unready?.ids ?? []) {
      const reason = rows.get(id)?.unready_reason ?? "unknown";
      plan.empty[reason] = (plan.empty[reason] ?? 0) + 1;
    }
  } else if (days.after.writable < days.before.writable) plan.held = `${days.after.writable} writable days where the committed week has ${days.before.writable}`;
  // Why it is held leads the line, since a log viewer cuts a long line before the weeks.
  const { held, empty, ...weeks } = plan;
  console.log(JSON.stringify({ event: "week_replan_dry_run", held, empty, days, ...weeks, rejected: entries.rejected }));
  return plan;
}

/** Commits the week from `from`, its kept dates as the dry run kept them, unguarded: the tick calls it only for a week its dry run did not hold. */
export async function applyReplan(siteId: string, from: string, now: Date): Promise<number> {
  return (await planWeek(siteId, { now, from, keepDates: true })).length;
}

function weekRow(row: OpportunityRow, date: string | null, reason: PlanReason | null): WeekRow {
  return { date, search: row.target_query, page: row.family === "improve" ? "update" : "new", type: row.type, points: reason?.points ?? null, state: reason?.research?.state ?? null };
}

// The store's reads, which a dry run passes through; anything else it is asked is a write, and it refuses one it does not hold.
const READS = new Set<keyof OpportunityStore>([
  "openRankable", "countUnused", "clusterable", "draftedOpportunityIds", "liveOpportunityIds", "draftedPages", "citedPages", "clustersAt", "topTens",
  "topTenRows", "askedBeside", "dismissedSearches", "plannedRows", "weeklyCommit", "currentReport",
  "lastStatusChangeAt", "latestCompletedScanAt", "byId", "byIds", "openFixPages", "marketFor", "notWorkingVerdicts", "hostedHostFor",
  "hostedOwnPages", "inventoryFor", "profileForSite", "knownContentNear", "refreshInputs", "refreshPages", "trackedPrompts", "footprintOpened",
  "draftsOnTopics", "researchHeld",
]);

/** The real store's reads with the readiness check's writes held in memory over them, and the commit dropped. */
function dryStore(base: OpportunityStore): OpportunityStore {
  const patches = new Map<string, Partial<OpportunityRow>>();
  const held: Partial<Record<keyof OpportunityStore, (...args: never[]) => Partial<OpportunityRow>>> = {
    setReadiness: (reason: UnreadyReason | null) => ({ ready: reason === null, unready_reason: reason }),
    setFitBand: (band: Winnability) => ({ fit_band: band }),
    setEvidence: (evidence: OpportunityRow["evidence"]) => ({ evidence }),
    markDone: () => ({ status: "done" }),
    markDismissed: () => ({ status: "dismissed", ready: false }),
    rest: (until: Date) => ({ rest_until: until.toISOString(), ready: false, unready_reason: "resting" }),
    becomeUpdate: (update: Partial<OpportunityRow>) => update,
  };
  const patch = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(patch);
    const id = (value as { id?: unknown } | null)?.id;
    return typeof id === "string" && patches.has(id) ? { ...(value as object), ...patches.get(id) } : value;
  };
  return new Proxy(base, {
    get(target, key: string | symbol) {
      if (typeof key !== "string" || key === "then") return undefined;
      const name = key as keyof OpportunityStore;
      if (name === "commitPlan") return async () => undefined;
      const write = held[name];
      if (write !== undefined) {
        return async (id: string, ...args: never[]) => void patches.set(id, { ...patches.get(id), ...write(...args) });
      }
      if (!READS.has(name)) throw new Error(`a dry re-plan writes nothing, and ${String(name)} is not a read`);
      const read = target[name] as ((...args: unknown[]) => Promise<unknown>) | undefined;
      // An optional read the store does not hold stays absent.
      if (read === undefined) return undefined;
      return async (...args: unknown[]) => patch(await read.apply(target, args));
    },
  });
}
