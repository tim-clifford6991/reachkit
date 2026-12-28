// SPEC §6: what each site cost, each UTC day of the week and over 30 days, estimated beside billed.
//
// The owner's cost page (`/app/costs`) reads this and nothing else. Every
// figure is a sum of `cost_site_day` rows (the ledger, grouped) or of
// `vendor_days` rows, so each one equals the rows it was read from.
// Money stays in US cents, the ledger's unit, until a figure is set against
// a euro one: the test sites' day, and a customer's 30 days against what its
// price leaves after VAT and card fees, converted at `USD_PER_EUR`. One
// customer's articles and scans are `./customer`'s.
//
// A billed figure is never read as zero where it is missing: a cell carries
// how many of its calls the vendor priced, and `null` where none.
import { planOf } from "@/lib/account/billing";
import { priceCentsAt } from "@/lib/account/offer/launch";
import { CARD_FEES, TEST_DAY_EUR, USD_PER_EUR, PRICE_TAX } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { addDays } from "@/lib/scan/weekly/week";
import { FIXED_VENDORS, previousMonth, utcDay } from "./vendor-days";

export const COST_DAYS = 7;
/** What a customer's cost and margin are read over. */
export const MONTH_DAYS = 30;
/** Days one read of the ledger's view asks for: each answer groups its days again for every page of rows. */
const READ_DAYS = 5;
/** How long the page waits for Stripe to name a price, asked beside the ledger's own reads. */
const PRICE_WAIT_MS = 2000;

export type Segment = "free" | "smoke" | "test" | "box";
export type CostVendor = "dataforseo" | "anthropic" | "own";
export type Activity = "free_scan" | "onboarding" | "weekly" | "topup" | "draft" | "rescore" | "smoke" | "test" | "box";

/** One `cost_site_day` row as PostgREST returns it: numerics as strings. */
export interface SiteDayRow {
  day: string;
  site_id: string | null;
  segment: Segment | null;
  vendor: CostVendor;
  activity: Activity;
  calls: number;
  estimated_cents: number | string;
  billed_cents: number | string | null;
  billed_calls: number;
  judged_cents: number | string;
  failed_calls: number;
  timeout_calls: number;
}

/** One `vendor_days` row. */
export interface VendorDay {
  vendor: string;
  day: string;
  kind: "usage" | "fixed";
  billed_cents: number | string | null;
  currency: "usd" | "eur";
}

export interface Cell {
  calls: number;
  estimatedCents: number;
  /** `null` where no call in the cell carried a charge. */
  billedCents: number | null;
  billedCalls: number;
  /** Billed where the vendor said, estimated where it did not. */
  judgedCents: number;
  failedCalls: number;
  timeoutCalls: number;
}

/** A site by its domain, or a named segment. */
export type Who = { kind: "site"; siteId: string; domain: string } | { kind: "segment"; segment: Segment };

/** One customer's last 30 days, whole sites only: a free scan that became no site is nobody's. */
export interface CustomerLine {
  siteId: string;
  domain: string;
  /** Whether anyone pays for the site; one nobody pays for is set against today's price. */
  paying: boolean;
  /** Whether a paying site's price is the one Stripe charges; where Stripe gave none, it is the sign-up day's. */
  priceRead: boolean;
  /** How many of the 30 days the site has existed. */
  days: number;
  cell: Cell;
  costEurCents: number;
  priceEurCents: number;
  /** The price without VAT, and what card fees and this cost leave of it, before fixed costs. */
  netEurCents: number;
  leftEurCents: number;
}

export interface VendorLine {
  day: string;
  vendor: "dataforseo" | "anthropic";
  /** The ledger's spend with this vendor. */
  recordedCents: number;
  /** What the vendor's own account says it billed; `null` where not read. */
  vendorBilledCents: number | null;
  /** Billed by the vendor less recorded; `null` where either is missing. */
  gapCents: number | null;
}

export interface CapDay {
  day: string;
  judgedCents: number;
  judgedEur: number;
  state: "ok" | "warn" | "over";
}

export interface FixedLine {
  vendor: (typeof FIXED_VENDORS)[number];
  /** In cents of `currency`; `null` where the vendor reported nothing. */
  cents: number | null;
  currency: "usd" | "eur";
}

export interface CostPage {
  /** The seven UTC days, newest first. */
  days: readonly string[];
  total: Cell;
  /** A paying customer at a loss first, then dearest first. */
  customers: readonly CustomerLine[];
  siteDays: readonly { day: string; who: Who; cell: Cell }[];
  activities: readonly { activity: Activity; cell: Cell }[];
  vendors: readonly VendorLine[];
  capDays: readonly CapDay[];
  fixedMonth: string;
  fixed: readonly FixedLine[];
  /** Whether Anthropic's own bill was read for any day of the week. */
  aiBilled: boolean;
}

const EMPTY: Cell = Object.freeze({ calls: 0, estimatedCents: 0, billedCents: null, billedCalls: 0, judgedCents: 0, failedCalls: 0, timeoutCalls: 0 });

function num(value: number | string | null): number | null {
  if (value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function round(cents: number): number {
  return Math.round(cents * 10000) / 10000;
}

function add(cell: Cell, more: Cell): Cell {
  return {
    calls: cell.calls + more.calls,
    estimatedCents: round(cell.estimatedCents + more.estimatedCents),
    billedCents: cell.billedCents === null && more.billedCents === null ? null : round((cell.billedCents ?? 0) + (more.billedCents ?? 0)),
    billedCalls: cell.billedCalls + more.billedCalls,
    judgedCents: round(cell.judgedCents + more.judgedCents),
    failedCalls: cell.failedCalls + more.failedCalls,
    timeoutCalls: cell.timeoutCalls + more.timeoutCalls,
  };
}

function cellOf(row: SiteDayRow): Cell {
  return {
    calls: row.calls,
    estimatedCents: num(row.estimated_cents) ?? 0,
    billedCents: num(row.billed_cents),
    billedCalls: row.billed_calls,
    judgedCents: num(row.judged_cents) ?? 0,
    failedCalls: row.failed_calls,
    timeoutCalls: row.timeout_calls,
  };
}

function whoKey(who: Who): string {
  return who.kind === "site" ? `site:${who.siteId}` : `segment:${who.segment}`;
}

export function usdCentsToEur(cents: number): number {
  return cents / 100 / USD_PER_EUR.rate;
}

/** The UTC days ending with `now`'s, newest first: the week's seven, or as many as asked. */
export function costDays(now: Date, count: number = COST_DAYS): string[] {
  return Array.from({ length: count }, (_, i) => addDays(utcDay(now), -i));
}

/** A month's price without VAT, and what its card fees and this cost leave of it, before fixed costs. */
export function leftOf(priceEurCents: number, costEurCents: number): { netEurCents: number; leftEurCents: number } {
  const netEurCents = priceEurCents / (1 + PRICE_TAX.rate);
  return { netEurCents, leftEurCents: netEurCents - priceEurCents * (CARD_FEES.card + CARD_FEES.billing) - CARD_FEES.fixedEurCents - costEurCents };
}

/** What a paying site's price is read from: the day its account was made, and what Stripe charges, `null` where it gave no price. */
export interface Payer {
  since: Date;
  chargedCents: number | null;
}

/** A customer who costs more than they pay. */
export const atLoss = (line: CustomerLine): boolean => line.paying && line.leftEurCents < 0;

/** The page's figures, from the rows. Pure. */
export function costPage(a: {
  now: Date;
  rows: readonly SiteDayRow[];
  vendorDays: readonly VendorDay[];
  domains: ReadonlyMap<string, string>;
  /** The test sites, which alone share the capped day. */
  testSites?: ReadonlySet<string>;
  /** Each paying site's payer; any other site is priced at `now`. */
  payers?: ReadonlyMap<string, Payer>;
  /** When each site was made. */
  created?: ReadonlyMap<string, Date>;
}): CostPage {
  const days = costDays(a.now);
  const inWeek = new Set(days);
  const fixedMonth = previousMonth(a.now);
  const month = costDays(a.now, MONTH_DAYS);
  const rows = a.rows.filter((row) => inWeek.has(row.day));
  const inMonth = new Set(month);
  const bySite = new Map<string, Cell>();
  for (const row of a.rows) if (row.site_id !== null && inMonth.has(row.day)) bySite.set(row.site_id, add(bySite.get(row.site_id) ?? EMPTY, cellOf(row)));

  const whoOf = (row: SiteDayRow): Who =>
    row.site_id === null
      ? { kind: "segment", segment: row.segment ?? "free" }
      : { kind: "site", siteId: row.site_id, domain: a.domains.get(row.site_id) ?? row.site_id };

  let total = EMPTY;
  const byWhoDay = new Map<string, { day: string; who: Who; cell: Cell }>();
  const byActivity = new Map<Activity, Cell>();
  const judgedByDay = new Map<string, number>();
  const recorded = new Map<string, number>();
  const into = (who: Who, day: string, cell: Cell) => {
    const key = whoKey(who);
    total = add(total, cell);
    const dayKey = `${day}|${key}`;
    byWhoDay.set(dayKey, { day, who, cell: add(byWhoDay.get(dayKey)?.cell ?? EMPTY, cell) });
    if (who.kind === "site" && a.testSites?.has(who.siteId)) judgedByDay.set(day, round((judgedByDay.get(day) ?? 0) + cell.judgedCents));
  };
  for (const row of rows) {
    const cell = cellOf(row);
    into(whoOf(row), row.day, cell);
    byActivity.set(row.activity, add(byActivity.get(row.activity) ?? EMPTY, cell));
    if (row.vendor !== "own") recorded.set(`${row.day}|${row.vendor}`, round((recorded.get(`${row.day}|${row.vendor}`) ?? 0) + cell.judgedCents));
  }

  const fixed: FixedLine[] = FIXED_VENDORS.map((vendor) => {
    const row = a.vendorDays.find((day) => day.kind === "fixed" && day.vendor === vendor && day.day === fixedMonth);
    return { vendor, cents: row === undefined ? null : num(row.billed_cents), currency: row?.currency ?? "usd" };
  });

  const customers: CustomerLine[] = [...bySite.entries()]
    .map(([siteId, cell]) => {
      const payer = a.payers?.get(siteId);
      const costEurCents = usdCentsToEur(cell.judgedCents) * 100;
      const charged = payer?.chargedCents ?? null;
      const priceEurCents = charged ?? priceCentsAt(payer?.since ?? a.now);
      const created = a.created?.get(siteId);
      const days = created === undefined ? MONTH_DAYS : month.filter((day) => day >= utcDay(created)).length;
      return { siteId, domain: a.domains.get(siteId) ?? siteId, paying: payer !== undefined, priceRead: charged !== null, days, cell, costEurCents, priceEurCents, ...leftOf(priceEurCents, costEurCents) };
    })
    .sort((x, y) => Number(atLoss(y)) - Number(atLoss(x)) || y.cell.judgedCents - x.cell.judgedCents);

  const usage = (vendor: string, day: string) =>
    num(a.vendorDays.find((row) => row.kind === "usage" && row.vendor === vendor && row.day === day)?.billed_cents ?? null);
  const vendors: VendorLine[] = days.flatMap((day) =>
    (["dataforseo", "anthropic"] as const).map((vendor) => {
      const recordedCents = recorded.get(`${day}|${vendor}`) ?? 0;
      const vendorBilledCents = usage(vendor, day);
      return { day, vendor, recordedCents, vendorBilledCents, gapCents: vendorBilledCents === null ? null : round(vendorBilledCents - recordedCents) };
    })
  );

  const capDays: CapDay[] = days.map((day) => {
    const judgedCents = judgedByDay.get(day) ?? 0;
    const judgedEur = usdCentsToEur(judgedCents);
    return { day, judgedCents, judgedEur, state: judgedEur >= TEST_DAY_EUR.cap ? "over" : judgedEur >= TEST_DAY_EUR.warn ? "warn" : "ok" };
  });

  const order = new Map(days.map((day, i) => [day, i]));
  return {
    days,
    total,
    customers,
    siteDays: [...byWhoDay.values()].sort((x, y) => (order.get(x.day) ?? 0) - (order.get(y.day) ?? 0) || y.cell.judgedCents - x.cell.judgedCents),
    activities: [...byActivity.entries()].map(([activity, cell]) => ({ activity, cell })).sort((x, y) => y.cell.judgedCents - x.cell.judgedCents),
    vendors,
    capDays,
    fixedMonth,
    fixed,
    aiBilled: vendors.some((line) => line.vendor === "anthropic" && line.vendorBilledCents !== null),
  };
}

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export function rowsOf<T>(result: QueryResult<T>, what: string): T[] {
  if (result.error) throw new Error(`readCostPage: could not read ${what}: ${result.error.message}`);
  return result.data ?? [];
}

/** The ledger's view over the 30 days, a few days a read and the reads side by side. */
async function monthRows(now: Date): Promise<SiteDayRow[]> {
  const days = costDays(now, MONTH_DAYS);
  const parts = Array.from({ length: MONTH_DAYS / READ_DAYS }, (_, i) => days.slice(i * READ_DAYS, (i + 1) * READ_DAYS));
  const reads = await Promise.all(
    parts.map((part) =>
      everyRow(() =>
        dbAdmin()
          .from("cost_site_day")
          .select("day, site_id, segment, vendor, activity, calls, estimated_cents, billed_cents, billed_calls, judged_cents, failed_calls, timeout_calls")
          .gte("day", part.at(-1)!)
          .lte("day", part[0]!)
          .order("day").order("site_id").order("segment").order("vendor").order("activity")
      )
    )
  );
  // The view's columns read as nullable; its group keys and counts never are.
  return reads.flatMap((read) => rowsOf(read, "the ledger") as SiteDayRow[]);
}

/** Every site, and who pays for each that is not a test one, at the price Stripe charges them. */
async function sitesAndPayers() {
  const [siteRead, userRead] = await Promise.all([
    everyRow(() => dbAdmin().from("sites").select("id, domain, is_test, user_id, created_at, provisioned_from_scan_id").order("created_at").order("id")),
    everyRow(() => dbAdmin().from("users").select("id, created_at, stripe_subscription_id").order("id")),
  ]);
  const sites = rowsOf(siteRead, "the sites");
  const holders = new Set(sites.flatMap((site) => (site.is_test ? [] : [site.user_id])));
  const paying = rowsOf(userRead, "the accounts").filter((user) => user.stripe_subscription_id !== null && holders.has(user.id));
  const byUser = new Map(
    await Promise.all(
      paying.map(async (user): Promise<[string, Payer]> => [user.id, { since: new Date(user.created_at), chargedCents: (await planOf(user.stripe_subscription_id, "main", PRICE_WAIT_MS))?.cents ?? null }])
    )
  );
  const payers = new Map(
    sites.flatMap((site) => {
      const payer = site.is_test ? undefined : byUser.get(site.user_id);
      return payer === undefined ? [] : [[site.id, payer] as const];
    })
  );
  return { sites, payers };
}

/** The page's figures for the UTC days ending `now`, and the free scan each site came from. Throws where a
 *  store cannot be read; the page then says so. */
export async function readCostPage(now: Date = new Date()): Promise<{ page: CostPage; fromScan: ReadonlyMap<string, string> }> {
  const from = costDays(now).at(-1)!;
  const [rows, vendorDays, { sites, payers }] = await Promise.all([
    monthRows(now),
    dbAdmin()
      .from("vendor_days")
      .select("vendor, day, kind, billed_cents, currency")
      .or(`day.gte.${from},day.eq.${previousMonth(now)}`),
    sitesAndPayers(),
  ]);
  // The view gives a free scan to the first site made from it, and to no other.
  const owner = new Map<string, string>();
  for (const site of sites) if (site.provisioned_from_scan_id !== null && !owner.has(site.provisioned_from_scan_id)) owner.set(site.provisioned_from_scan_id, site.id);
  const page = costPage({
    now,
    rows,
    vendorDays: rowsOf(vendorDays, "what the vendors billed") as VendorDay[],
    domains: new Map(sites.flatMap((site) => (site.domain === null ? [] : [[site.id, site.domain] as const]))),
    testSites: new Set(sites.flatMap((site) => (site.is_test ? [site.id] : []))),
    payers,
    created: new Map(sites.map((site) => [site.id, new Date(site.created_at)] as const)),
  });
  return { page, fromScan: new Map([...owner].map(([scanId, siteId]) => [siteId, scanId] as const)) };
}
