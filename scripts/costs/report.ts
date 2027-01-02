// scripts/costs/report.ts — what `npm run costs` works out and prints
// (SPEC §6, owner 2026-10-11, issue 1408; D57, issue 1286).
//
// Two sides, for today and each of the seven days before it (UTC days):
//
//   * **billed** — what the vendor says. DataForSEO: the drop in the
//     account's balance between the hourly readings at each end of the day,
//     with any deposit added back; where no reading stands at the day's
//     opening, the vendor's own total for its day. AI: Anthropic's cost
//     report for the day, where an admin key let the snapshot read it.
//   * **recorded** — what we wrote down from our own price list: the
//     production `fetches` ledger and the box's test spend log.
//
// They are warned about when they differ by more than 10% or by more than
// 10¢, and not compared where the production ledger was not read. The
// test sites' day is judged on the box's own spend log, at the
// vendor's charge where a row carries one; billed is account-wide, so it
// includes production and is printed beside the cap, never against it.
//
// Pure: it reads no file and calls nothing. `scripts/costs.mjs` hands it the
// rows.
import { priceCentsAt } from "@/lib/account/offer/launch";
import { CARD_FEES, PRICE_TAX, TEST_DAY_EUR, USD_PER_EUR } from "@/lib/config/constants";
import { cents as money, dollars } from "../lib/money.mjs";
import { ACTIVE_CPU_BUDGET_CPU_HOURS_PER_MONTH, monthDaysRead, TARGET } from "../vendor-snapshot.mjs";

/** The test sites' day and where its warning starts. */
export const DAY_CAP_EUR = TEST_DAY_EUR.cap;
export const DAY_WARN_EUR = TEST_DAY_EUR.warn;
/** Billed and recorded are warned about past either of these (issue 1408). */
const GAP_SHARE = 0.1;
const GAP_CENTS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** A reading counts as the one at a day's boundary when it was taken from
 *  ninety minutes before midnight to ten minutes after: the timer fires on
 *  the hour, and one missed run still leaves the hour before. */
const BOUNDARY_BEFORE_MS = 1.5 * HOUR_MS;
const BOUNDARY_AFTER_MS = 10 * 60 * 1000;

export type Vendor = "dataforseo" | "ai";

/** One line of the box's spend log (`scripts/spend-log.mjs`). */
export interface SpendRow {
  at: string;
  issue: string;
  script: string;
  source: string;
  cents: number;
  billed: number | null;
}

/** Production spend from `fetches`, one row a call or a day's sum. */
export interface LedgerRow {
  day: string;
  source: string;
  cents: number;
  billed: number | null;
}

/** One line of `scripts/vendor-snapshot.mjs`. */
export interface Snapshot {
  at: string;
  dataforseo?: { balanceCents: number; depositedCents: number; dayCents?: number; day?: string; timezone?: string };
  anthropic?: { days: Record<string, number> };
  vercel?: VercelReading;
}

/** A field Vercel reported nothing for is absent, never 0. */
export interface VercelFigures {
  cpuSeconds?: number;
  projectCpuSeconds?: number;
  invocations?: number;
  requests?: number;
  transferGb?: number;
}

export interface VercelReading {
  days: Record<string, VercelFigures>;
  month: string;
  monthToDate: VercelFigures;
  sitesOnAutopilot?: number;
  cpuSecondsPerSite?: number;
  names?: { count: number; addedPeakHour: number };
}

/** Active CPU from the latest reading that holds one; `null` where none does. */
export interface VercelCpu {
  at: string;
  yesterday: { day: string } & VercelFigures;
  /** Over the measured days of the seven before today. */
  weekMean: { cpuSeconds: number; days: number } | null;
  month: string;
  /** `null` where the latest reading is of an earlier month. */
  monthToDate: VercelFigures | null;
  /** "N of M days read" across every stored reading. */
  daysRead: string;
  budgetSeconds: number;
  sitesOnAutopilot?: number;
  cpuSecondsPerSite?: number;
  names?: VercelReading["names"];
}

export interface VendorDay {
  /** The box's test spend, and production's; `null` where the production
   *  ledger could not be read. Both are the price book's figures. */
  tests: number;
  production: number | null;
  recorded: number;
  billed: number | null;
  /** How `billed` was read: `null` where it is not known. */
  billedFrom: "balance" | "vendor day" | "cost report" | null;
  /** Set where billed and recorded differ by more than 10% or 10¢; never
   *  where the production ledger was not read. */
  gap: { cents: number; share: number } | null;
  /** Calls whose own row carries the vendor's charge: that charge, and the
   *  estimate recorded for the same calls. */
  calls: { billed: number; estimated: number; count: number };
}

export interface DayLine {
  day: string;
  dataforseo: VendorDay;
  ai: VendorDay;
  /** The box's own spend that day, from its spend log: what the test day caps. */
  judgedCents: number;
  state: "ok" | "warn" | "over";
}

export interface CostsReport {
  /** Oldest first; the last is today. */
  days: DayLine[];
  today: DayLine;
  /** Today's test spend from the box, by issue. */
  byIssue: { issue: string; cents: number }[];
  capCents: number;
  warnCents: number;
  ledgerRead: boolean;
  /** Whether the box holds an Anthropic admin key at all. */
  adminKey: boolean;
  /** The account's timezone, where the vendor's own day total was used. */
  vendorDayZone: string | null;
  vercel: VercelCpu | null;
}

const DATAFORSEO_SOURCE = /^(?:\/v3\/)?(?:serp|dataforseo_labs|ai_optimization|on_page|keywords_data)\/|^dataforseo[:_]/;

/** Whose bill a ledger `source` is on. DataForSEO's are its endpoint paths;
 *  every other paid source is a model call site. */
export function vendorOf(source: string): Vendor {
  return DATAFORSEO_SOURCE.test(source) ? "dataforseo" : "ai";
}

const dayOf = (at: string): string => new Date(at).toISOString().slice(0, 10);
const startOf = (day: string): number => Date.parse(`${day}T00:00:00.000Z`);

/** The latest reading taken at a day boundary, if one was. */
function atBoundary(readings: readonly Snapshot[], instant: number): Snapshot | undefined {
  let found: Snapshot | undefined;
  for (const reading of readings) {
    const at = Date.parse(reading.at);
    if (at >= instant - BOUNDARY_BEFORE_MS && at <= instant + BOUNDARY_AFTER_MS) found = reading;
  }
  return found;
}

function dataForSeoBilled(snapshots: readonly Snapshot[], day: string, today: string): Pick<VendorDay, "billed" | "billedFrom"> {
  const readings = snapshots.filter((s) => s.dataforseo !== undefined);
  const open = atBoundary(readings, startOf(day));
  const close = day === today ? readings.at(-1) : atBoundary(readings, startOf(day) + DAY_MS);
  if (open?.dataforseo && close?.dataforseo && Date.parse(close.at) > Date.parse(open.at)) {
    const spent = open.dataforseo.balanceCents - close.dataforseo.balanceCents + (close.dataforseo.depositedCents - open.dataforseo.depositedCents);
    return { billed: Math.max(0, spent), billedFrom: "balance" };
  }
  // No reading at the day's opening: the vendor's own total for its day,
  // from the last reading that names this date.
  const named = readings.filter((s) => s.dataforseo?.day === day && s.dataforseo.dayCents !== undefined).at(-1);
  if (named?.dataforseo?.dayCents !== undefined) return { billed: named.dataforseo.dayCents, billedFrom: "vendor day" };
  return { billed: null, billedFrom: null };
}

function aiBilled(snapshots: readonly Snapshot[], day: string): Pick<VendorDay, "billed" | "billedFrom"> {
  const reading = snapshots.filter((s) => s.anthropic?.days[day] !== undefined).at(-1);
  const cents = reading?.anthropic?.days[day];
  return cents === undefined ? { billed: null, billedFrom: null } : { billed: cents, billedFrom: "cost report" };
}

function gapOf(billed: number | null, recorded: number): VendorDay["gap"] {
  if (billed === null) return null;
  const cents = Math.abs(billed - recorded);
  const base = billed > 0 ? billed : recorded;
  const share = base > 0 ? cents / base : 0;
  return cents > GAP_CENTS || share > GAP_SHARE ? { cents, share } : null;
}

function vercelCpu(snapshots: readonly Snapshot[], today: string): VercelCpu | null {
  const latest = snapshots.filter((s) => s.vercel !== undefined).at(-1);
  if (latest?.vercel === undefined) return null;
  const { days, month, monthToDate, sitesOnAutopilot, cpuSecondsPerSite, names } = latest.vercel;
  const back = (n: number): string => new Date(startOf(today) - n * DAY_MS).toISOString().slice(0, 10);
  const week = [1, 2, 3, 4, 5, 6, 7].map((n) => days[back(n)]?.cpuSeconds).filter((v): v is number => v !== undefined);
  return {
    at: latest.at,
    yesterday: { day: back(1), ...days[back(1)] },
    weekMean: week.length === 0 ? null : { cpuSeconds: week.reduce((sum, v) => sum + v, 0) / week.length, days: week.length },
    month: today.slice(0, 7),
    monthToDate: month === today.slice(0, 7) ? monthToDate : null,
    daysRead: monthDaysRead(snapshots.map((s) => s.vercel), new Date(startOf(today))),
    budgetSeconds: ACTIVE_CPU_BUDGET_CPU_HOURS_PER_MONTH * 3600,
    ...(sitesOnAutopilot === undefined ? {} : { sitesOnAutopilot }),
    ...(cpuSecondsPerSite === undefined ? {} : { cpuSecondsPerSite }),
    ...(names === undefined ? {} : { names }),
  };
}

export function reconcile(a: { spend: readonly SpendRow[]; ledger: readonly LedgerRow[] | null; snapshots: readonly Snapshot[]; adminKey: boolean; now?: Date }): CostsReport {
  const today = (a.now ?? new Date()).toISOString().slice(0, 10);
  const capCents = DAY_CAP_EUR * USD_PER_EUR.rate * 100;
  const warnCents = DAY_WARN_EUR * USD_PER_EUR.rate * 100;
  const snapshots = [...a.snapshots].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));

  const days: DayLine[] = [];
  for (let back = 7; back >= 0; back -= 1) {
    const day = new Date(startOf(today) - back * DAY_MS).toISOString().slice(0, 10);
    const tests = a.spend.filter((row) => dayOf(row.at) === day);
    const production = a.ledger?.filter((row) => row.day === day) ?? null;
    const line = (vendor: Vendor): VendorDay => {
      const mine = <T extends { source: string }>(rows: readonly T[]): T[] => rows.filter((row) => vendorOf(row.source) === vendor);
      const sum = (rows: readonly { cents: number }[]): number => rows.reduce((total, row) => total + row.cents, 0);
      const testCents = sum(mine(tests));
      const productionCents = production === null ? null : sum(mine(production));
      const recorded = testCents + (productionCents ?? 0);
      const charged = [...mine(tests), ...mine(production ?? [])].filter((row) => row.billed !== null);
      const billed = vendor === "dataforseo" ? dataForSeoBilled(snapshots, day, today) : aiBilled(snapshots, day);
      return {
        tests: testCents,
        production: productionCents,
        recorded,
        ...billed,
        // Without production's side, recorded is not the bill's counterpart.
        gap: productionCents === null ? null : gapOf(billed.billed, recorded),
        calls: { billed: charged.reduce((total, row) => total + (row.billed ?? 0), 0), estimated: sum(charged), count: charged.length },
      };
    };
    const dataforseo = line("dataforseo");
    const ai = line("ai");
    const judgedCents = tests.reduce((total, row) => total + (row.billed ?? row.cents), 0);
    days.push({ day, dataforseo, ai, judgedCents, state: judgedCents >= capCents ? "over" : judgedCents >= warnCents ? "warn" : "ok" });
  }

  const issues = new Map<string, number>();
  for (const row of a.spend) if (dayOf(row.at) === today) issues.set(row.issue, (issues.get(row.issue) ?? 0) + row.cents);

  return {
    days,
    today: days.at(-1)!,
    byIssue: [...issues].map(([issue, cents]) => ({ issue, cents })).sort((x, y) => y.cents - x.cents || x.issue.localeCompare(y.issue)),
    capCents,
    warnCents,
    ledgerRead: a.ledger !== null,
    adminKey: a.adminKey,
    vendorDayZone: snapshots.filter((s) => s.dataforseo?.timezone !== undefined).at(-1)?.dataforseo?.timezone ?? null,
    vercel: vercelCpu(snapshots, today),
  };
}

const both = (cents: number): string => `${dollars(cents)} (€${(cents / 100 / USD_PER_EUR.rate).toFixed(2)})`;
const NAMES: Record<Vendor, string> = { dataforseo: "DataForSEO", ai: "AI" };

function billedWords(line: VendorDay, zone: string | null): string {
  if (line.billed === null) return "billed not known";
  const how =
    line.billedFrom === "balance" ? "balance drop" : line.billedFrom === "vendor day" ? `the vendor's day total${zone === null ? "" : `, ${zone}`}` : "Anthropic's cost report";
  return `billed ${money(line.billed)} (${how})`;
}

function recordedWords(line: VendorDay): string {
  return `recorded ${money(line.recorded)} (tests ${money(line.tests)} + production ${line.production === null ? "unread" : money(line.production)})`;
}

function gapWords(line: VendorDay): string {
  return line.gap === null ? "" : `differ by ${money(line.gap.cents)} (${Math.round(line.gap.share * 100)}%)`;
}

const UNCOMPARED = "not compared, production ledger unread";

const NOT_MEASURED = "not measured";
const cpuHours = (seconds: number): string => `${(seconds / 3600).toFixed(2)} CPU-hours`;
const share = (part: number, whole: number): string => (whole > 0 ? ` (${Math.round((part / whole) * 100)}%)` : "");
const ours = (f: VercelFigures): string =>
  `reachkit ${f.projectCpuSeconds === undefined ? NOT_MEASURED : `${cpuHours(f.projectCpuSeconds)}${f.cpuSeconds === undefined ? "" : share(f.projectCpuSeconds, f.cpuSeconds)}`}`;

/** The Active CPU block: a figure not read says so, never 0. */
export function renderVercel(cpu: VercelCpu | null): string[] {
  if (cpu === null) return ["Vercel Active CPU: not measured (no reading of Vercel's billing charges)"];
  const { yesterday, weekMean, monthToDate, budgetSeconds } = cpu;
  const mtd = monthToDate?.cpuSeconds;
  return [
    `Vercel Active CPU, team-wide, which includes the team's other projects (read ${cpu.at})`,
    `  Yesterday (${yesterday.day}): ${yesterday.cpuSeconds === undefined ? NOT_MEASURED : cpuHours(yesterday.cpuSeconds)}; ${ours(yesterday)}`,
    `  7-day mean: ${weekMean === null ? NOT_MEASURED : `${cpuHours(weekMean.cpuSeconds)} a day (${weekMean.days} of 7 days measured)`}`,
    `  Month to date (${cpu.month}): ${mtd === undefined ? NOT_MEASURED : `${cpuHours(mtd)} (${cpu.daysRead}), ${Math.round((mtd / budgetSeconds) * 100)}% of ${TARGET}`}; ${ours(monthToDate ?? {})}`,
    `  Per site yesterday: ${
      cpu.cpuSecondsPerSite === undefined || cpu.sitesOnAutopilot === undefined ? NOT_MEASURED : `${cpu.cpuSecondsPerSite.toFixed(1)} CPU-seconds across ${cpu.sitesOnAutopilot} sites on autopilot`
    }`,
  ];
}

/** What the Vercel team and project hold before something has to be raised (`docs/RUNBOOK.md` §8, *Limits*). */
const LIMITS = { requests: 1_000_000, transferGb: 1_000, names: 100_000, namesAnHour: 120 };
const LIMIT_WARN = 0.75;

/** Each limit against its latest reading; one not read says so, never 0. */
function renderLimits(cpu: VercelCpu | null): string[] {
  const line = (name: string, used: number | undefined, limit: number, unit = ""): string =>
    used === undefined
      ? `  ${name}: ${NOT_MEASURED}`
      : `  ${used >= limit * LIMIT_WARN ? "WARNING: " : ""}${name}: ${used.toLocaleString("en", { maximumFractionDigits: 1 })}${unit} of ${limit.toLocaleString("en")}${unit}${share(used, limit)}`;
  return [
    `Vercel limits${cpu === null ? "" : `, ${cpu.month} to date, team-wide (read ${cpu.at})`}`,
    line("Requests", cpu?.monthToDate?.requests, LIMITS.requests),
    line("Transfer", cpu?.monthToDate?.transferGb, LIMITS.transferGb, " GB"),
    line("Names on the project", cpu?.names?.count, LIMITS.names),
    line("Most names added in one hour, last 7 days", cpu?.names?.addedPeakHour, LIMITS.namesAnHour),
  ];
}

/** What `npm run costs` prints. */
export function render(report: CostsReport): string {
  const { today } = report;
  const lines = [
    `Costs, UTC days. Figures are US cents; €1 = $${USD_PER_EUR.rate} (${USD_PER_EUR.source}, ${USD_PER_EUR.asOf}).`,
    "",
    `Today (${today.day})`,
  ];
  for (const vendor of ["dataforseo", "ai"] as const) {
    const line = today[vendor];
    lines.push(`  ${NAMES[vendor].padEnd(11)} ${billedWords(line, report.vendorDayZone)}; ${recordedWords(line)}${line.billed !== null && line.production === null ? `; ${UNCOMPARED}` : ""}`);
    if (line.gap !== null) lines.push(`  WARNING: ${NAMES[vendor]} billed and recorded ${gapWords(line)}.`);
    if (line.calls.count > 0) lines.push(`              Calls that carry the vendor's own charge: ${line.calls.count}, ${money(line.calls.billed)} billed against ${money(line.calls.estimated)} estimated`);
  }
  if (!report.adminKey) lines.push("  AI spend: estimated from tokens; no admin key");
  // No reading of the credit left is ever taken, so it is never shown as a figure or as healthy.
  lines.push("  AI credit left: not known; Anthropic's balance is not read, and a run-out ends the day as generate:vendor_funds");
  if (!report.ledgerRead) lines.push("  Production ledger: not read (no database key on the box, and no --ledger file). Recorded is test spend only.");

  const billedOnly = (line: VendorDay): string => (line.billed === null ? "not known" : money(line.billed));
  lines.push(
    "",
    `  Against the test sites' €${DAY_CAP_EUR.toFixed(2)} a day (${money(report.capCents)}): ${both(today.judgedCents)}, the box's spend log`,
    `  Billed, account-wide, includes production: DataForSEO ${billedOnly(today.dataforseo)}, AI ${billedOnly(today.ai)}. Not held against the cap.`
  );
  if (today.state === "over") lines.push(`  OVER: today's spend has reached €${DAY_CAP_EUR.toFixed(2)}. Stop and ask the owner before another live call.`);
  if (today.state === "warn") lines.push(`  WARNING: today's spend is past €${DAY_WARN_EUR.toFixed(2)} of the test sites' €${DAY_CAP_EUR.toFixed(2)} a day.`);

  if (report.byIssue.length > 0) {
    lines.push("", "  Test spend from the box today, by issue (recorded):");
    for (const row of report.byIssue) lines.push(`    ${row.issue.padEnd(14)} ${money(row.cents)}`);
  }

  const cell = (line: VendorDay): string => `${line.billed === null ? "—" : money(line.billed)} / ${money(line.recorded)}`.padEnd(22);
  lines.push("", "Today and the last 7 days: billed / recorded", `  ${"day".padEnd(11)} ${"DataForSEO".padEnd(22)} ${"AI".padEnd(22)} box, against the cap`);
  for (const day of [...report.days].reverse()) {
    const notes = [
      ...(["dataforseo", "ai"] as const).filter((vendor) => day[vendor].gap !== null).map((vendor) => `WARNING ${NAMES[vendor]} ${gapWords(day[vendor])}`),
      ...(["dataforseo", "ai"] as const)
        .filter((vendor) => day[vendor].billed !== null && day[vendor].production === null)
        .map((vendor) => `${NAMES[vendor]} billed ${money(day[vendor].billed!)}; ${UNCOMPARED}`),
      ...(day.state === "over" ? [`over €${DAY_CAP_EUR.toFixed(2)}`] : []),
    ];
    lines.push(`  ${day.day.padEnd(11)} ${cell(day.dataforseo)} ${cell(day.ai)} ${both(day.judgedCents)}${notes.length === 0 ? "" : `  ${notes.join("; ")}`}`);
  }
  lines.push("", ...renderVercel(report.vercel), "", ...renderLimits(report.vercel));
  return lines.join("\n");
}

/** One site's last 30 UTC days, as `docs/RUNBOOK.md` §8's second query gives it. Cents are US cents, billed where the
 *  vendor said; the averages leave out test writes and anything partly paid for before these days. */
export interface CustomerRow {
  domain: string;
  paying: boolean;
  /** The day the account was made, which sets the price where Stripe's own is not filled in. */
  since: string;
  days: number;
  cost_cents: number;
  ai_cents: number;
  articles_cents: number;
  edits_cents: number;
  loose_cents: number;
  articles: number;
  article_cents: number | null;
  weeklies: number;
  weekly_cents: number | null;
  /** What Stripe charges, in euro cents, filled in by hand. */
  price_cents: number | null;
}

export interface CustomersFile {
  customers: CustomerRow[];
  activities: { activity: string; estimated_cents: number; billed_cents: number | null; failed: number }[];
  fixed: { vendor: string; billed_cents: number | null; currency: "usd" | "eur" }[];
}

/** A month's price without VAT, and what card fees and this cost leave of it, before fixed costs. Euro cents. */
export function leftOf(priceEurCents: number, costEurCents: number): { net: number; left: number } {
  const net = priceEurCents / (1 + PRICE_TAX.rate);
  return { net, left: net - priceEurCents * (CARD_FEES.card + CARD_FEES.billing) - CARD_FEES.fixedEurCents - costEurCents };
}

/** Each site's 30 days with its margin, a paying one at a loss first; then the week by activity and last month's fixed costs. */
export function renderCustomers(file: CustomersFile, now: Date = new Date()): string {
  const eur = (cents: number): string => `€${(cents / 100).toFixed(2)}`;
  const mean = (cents: number | null, of: number): string => (cents === null ? "none" : `${money(cents)} (${of})`);
  const sites = file.customers
    .map((row) => {
      const price = row.price_cents ?? priceCentsAt(row.paying ? new Date(row.since) : now);
      return { row, price, ...leftOf(price, row.cost_cents / USD_PER_EUR.rate) };
    })
    .sort((x, y) => Number(y.row.paying && y.left < 0) - Number(x.row.paying && x.left < 0) || y.row.cost_cents - x.row.cost_cents);
  const lines = ["Each site, last 30 days. Margin is the price without VAT, less card fees and this cost, before fixed costs."];
  for (const { row, price, net, left } of sites) {
    const basis = !row.paying ? "nobody pays; today's price" : row.price_cents === null ? "the sign-up day's price, not Stripe's" : "Stripe's price";
    const scans = row.cost_cents - row.articles_cents - row.edits_cents - row.loose_cents;
    lines.push(
      `  ${row.domain}${row.days < 30 ? ` (${row.days} days)` : ""}: ${both(row.cost_cents)}; ${row.paying && left < 0 ? "LOSS " : ""}${eur(left)} left of ${eur(net)}, ${Math.round((left / net) * 100)}% at ${eur(price)} (${basis})`,
      `    AI ${money(row.ai_cents)}, search ${money(row.cost_cents - row.ai_cents)}; articles ${money(row.articles_cents)}, scans ${money(scans)}, edits to live pages ${money(row.edits_cents)}, tied to no article ${money(row.loose_cents)}`,
      `    Average article ${mean(row.article_cents, row.articles)}, weekly scan ${mean(row.weekly_cents, row.weeklies)}`
    );
  }
  lines.push("", "Last 7 days by activity: estimated / billed / calls failed or timed out");
  for (const row of file.activities) lines.push(`  ${row.activity.padEnd(11)} ${money(row.estimated_cents)} / ${row.billed_cents === null ? "not billed" : money(row.billed_cents)} / ${row.failed}`);
  lines.push("", "Fixed costs, last month");
  for (const row of file.fixed) lines.push(`  ${row.vendor.padEnd(11)} ${row.billed_cents === null ? "not reported" : row.currency === "eur" ? eur(row.billed_cents) : dollars(row.billed_cents)}`);
  return lines.join("\n");
}
