// SPEC §2 *The free first page*: its one stored record. Each website entered is a `scans` row at tier `first_page`, with its date,
// tag and the page it came from. One row a website holds the page (a partial unique index), so the next visitor gets it at no cost.
// A page written from a visitor's own words stays on that visitor's row and is shown to no one else.
import { FREE_PAGE } from "@/lib/config/constants";
import { dbAdmin, type Json } from "@/lib/db";
import type { FirstPage, FirstPageFailure, FirstPageSaved, FirstPageStage } from "@/lib/first-page";
import type { RefTag } from "@/lib/analytics/ref";
import type { NetworkKey } from "@/lib/scan/admission";
import { DAY_MS } from "@/lib/scan/weekly/week";

export const TIER = "first_page";
/** `came_from` of a visit the owner made for a contact. No form can store it: what a visitor came from starts with a slash. */
export const OWNERS = "owner";
const UNIQUE_VIOLATION = "23505";

/** `scans.first_page`: plain JSON, written whole by the one run that holds the row. */
export interface FlowRecord {
  /** What the writing module bought already; read by it alone. */
  saved?: FirstPageSaved;
  /** What a screen may show of the run so far, one of each kind. */
  stages?: FirstPageStage[];
  /** When the visitor's wait began. */
  startedAt?: string;
  sentence?: string;
  /** Paid from this page's own Start, so its buyer has read it. */
  boughtHere?: true;
  /** An email address was given and a network's allowance taken for it, which is taken once a page. */
  wanted?: true;
  /** Not written before this instant: kept for a later day or, once given up, closed to the next visitor until then. */
  notBefore?: string;
  tries?: number;
  /** Counts the changes and the runs, so none acts on the row as it was before another. */
  rev?: number;
  failure?: FirstPageFailure;
  page?: FirstPage;
  /** What the owner may have written, and which of it they picked. */
  choices?: string[];
  picked?: string;
}

/** The row that holds a website's page, or is to. */
export interface PageRow {
  readonly scanId: string;
  readonly domain: string;
  readonly createdAt: string;
  /** `refused` ends it: no later run can end differently. */
  readonly state: "writing" | "written" | "refused";
  readonly claimedAt: string | null;
  readonly record: FlowRecord;
}

const COLUMNS = "id, domain, created_at, free_page_state, free_page_claimed_at, first_page";

interface Stored {
  id: string;
  domain: string;
  created_at: string;
  free_page_state: string | null;
  free_page_claimed_at: string | null;
  first_page: unknown;
}

function rowOf(row: Stored | undefined): PageRow | null {
  if (row === undefined || row.free_page_state === null) return null;
  return { scanId: row.id, domain: row.domain, createdAt: row.created_at, state: row.free_page_state as PageRow["state"], claimedAt: row.free_page_claimed_at, record: (row.first_page ?? {}) as FlowRecord };
}

const json = (record: FlowRecord): Json => record as unknown as Json;

function asked<T>(what: string, read: { data: T | null; error: { message: string } | null }): T {
  if (read.error !== null || read.data === null) throw new Error(`free-page.${what}: ${read.error?.message ?? "no answer"}`);
  return read.data;
}

/** Stores the website the moment it is entered. */
export async function insertVisit(a: { domain: string; network: NetworkKey | null; ref: RefTag | null; cameFrom: string | null }): Promise<string> {
  const rows = asked("insertVisit", await dbAdmin().from("scans").insert({ domain: a.domain, tier: TIER, status: "done", network_hash: a.network, ref: a.ref, came_from: a.cameFrom }).select("id"));
  return rows[0]!.id;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function visitOf(id: string): Promise<{ id: string; domain: string; ref: RefTag | null; cameFrom: string | null; createdAt: string } | null> {
  if (!UUID.test(id)) return null;
  const row = asked("visitOf", await dbAdmin().from("scans").select("id, domain, ref, came_from, created_at").eq("id", id).eq("tier", TIER).limit(1))[0];
  return row === undefined ? null : { id: row.id, domain: row.domain, ref: row.ref as RefTag | null, cameFrom: row.came_from, createdAt: row.created_at };
}

/** The page this visitor reads: the one written from their own words, else the website's. */
export async function pageRowFor(visit: { id: string; domain: string }): Promise<PageRow | null> {
  const rows = asked("pageRowFor", await dbAdmin().from("scans").select(COLUMNS).eq("domain", visit.domain).eq("tier", TIER).not("free_page_state", "is", null).or(`id.eq.${visit.id},first_page->>sentence.is.null`)).map(rowOf);
  return rows.find((row) => row?.scanId === visit.id && row.record.sentence !== undefined) ?? rows.find((row) => row?.record.sentence === undefined) ?? null;
}

/** The website's own finished page, for the site that was bought from it. */
export async function finishedPage(scanId: string): Promise<FirstPage | null> {
  const visit = await visitOf(scanId);
  const row = visit === null ? null : await pageRowFor(visit);
  return row?.state === "written" ? (row.record.page ?? null) : null;
}

/** Gives the website its page row, where it has none: the one given where that was left for it (`leavePage`), else the newest left, else this visit. */
export async function holdPage(visit: { id: string; domain: string }): Promise<void> {
  const spare = asked("holdPage", await dbAdmin().from("scans").select("id").eq("domain", visit.domain).eq("tier", TIER).is("free_page_state", null).not("first_page", "is", null).order("created_at", { ascending: false }));
  // Two answers at once each leave a copy, and the other's may be about to go.
  const left = spare.find((row) => row.id === visit.id) ?? spare[0];
  const patch = { free_page_state: "writing", ...(left === undefined ? { first_page: json({}) } : {}) };
  const { error } = await dbAdmin().from("scans").update(patch).eq("id", left?.id ?? visit.id).is("free_page_state", null).select("id");
  if (error !== null && error.code !== UNIQUE_VIOLATION) throw new Error(`free-page.holdPage: ${error.message}`);
}

/** Whether a row's holder may still be running. */
export const isHeld = (row: PageRow, at: Date): boolean => row.claimedAt !== null && Date.parse(row.claimedAt) >= at.getTime() - FREE_PAGE.claimStaleMinutes * 60_000;

/** When its visitor asked for it: a website typed and left is no request. */
export const askedAt = (row: PageRow): string => row.record.startedAt ?? new Date(row.createdAt).toISOString();

/** Changes a row no run holds; false where one does, or it changed since it was read. */
export async function changeIdle(row: PageRow, record: FlowRecord, state: PageRow["state"] = "writing"): Promise<boolean> {
  const { rev } = row.record;
  const update = dbAdmin().from("scans").update({ first_page: json({ ...record, rev: (rev ?? 0) + 1 }), free_page_state: state }).eq("id", row.scanId).eq("free_page_state", row.state).is("free_page_claimed_at", null);
  return asked("changeIdle", await (rev === undefined ? update.is("first_page->>rev", null) : update.eq("first_page->>rev", String(rev))).select("id")).length > 0;
}

/** Copies what the website's row holds to a row of its own, for `holdPage` to put in place once this one is its visitor's. */
async function leavePage(row: PageRow): Promise<string> {
  return asked("leavePage", await dbAdmin().from("scans").insert({ domain: row.domain, tier: TIER, status: "done", first_page: json(row.record) }).select("id"))[0]!.id;
}

/** Gives the visitor's own words a row of their own: this visit's. What was read of their website goes with them, and `site`, the website's row, stays for everyone else. */
export async function holdWithWords(scanId: string, site: PageRow, told: { sentence: string; notBefore?: string }): Promise<boolean> {
  const { saved } = site.record, words = { ...(saved === undefined ? {} : { saved }), ...told };
  const left = site.scanId === scanId ? await leavePage(site) : null;
  const patch = { free_page_state: "writing", first_page: json({ ...words, wanted: true, startedAt: new Date().toISOString(), rev: Date.now() }) };
  const held = asked("holdWithWords", await dbAdmin().from("scans").update(patch).eq("id", scanId).eq("tier", TIER).is("free_page_claimed_at", null).is("first_page->>sentence", null).or("free_page_state.is.null,free_page_state.eq.writing").select("id")).length > 0;
  if (left !== null && held) await holdPage({ id: left, domain: site.domain });
  else if (left !== null) await dbAdmin().from("scans").delete().eq("id", left).is("free_page_state", null);
  return held;
}

/** Takes the row as it was read for one run, or `null` where another run has it or it changed. The instant is the run's token on
 *  every later write, and is the clock's own: a job's time can be old, and its claim would then look like a dead run's. */
export async function claimPage(row: PageRow): Promise<string | null> {
  const at = new Date(), { rev } = row.record;
  const token = at.toISOString(), stale = new Date(at.getTime() - FREE_PAGE.claimStaleMinutes * 60_000).toISOString();
  const update = dbAdmin().from("scans").update({ free_page_claimed_at: token }).eq("id", row.scanId).eq("free_page_state", "writing").or(`free_page_claimed_at.is.null,free_page_claimed_at.lt."${stale}"`);
  const rows = asked("claimPage", await (rev === undefined ? update.is("first_page->>rev", null) : update.eq("first_page->>rev", String(rev))).select("id"));
  return rows.length > 0 ? token : null;
}

/** Writes what the run knows. A run whose claim was taken over stops here, before it pays for more. */
export async function keepPage(scanId: string, token: string, record: FlowRecord, end?: "written" | "refused" | "released"): Promise<void> {
  const page = record.page;
  const patch = {
    first_page: json(record),
    ...(end === undefined || end === "released" ? {} : { free_page_state: end }),
    ...(end === undefined ? {} : { free_page_claimed_at: null }),
    ...(end === "written" && page !== undefined ? { free_page_title: page.title, free_page_markdown: page.bodyMarkdown } : {}),
  };
  const rows = asked("keepPage", await dbAdmin().from("scans").update(patch).eq("id", scanId).eq("free_page_claimed_at", token).select("id"));
  if (rows.length === 0) throw new Error("free-page.keepPage: another run holds this page");
}

/** How many pages kept for a later day were asked for before this one. */
export async function keptBefore(asked: string, now: Date): Promise<number> {
  const { count, error } = await dbAdmin().from("scans").select("id", { count: "exact", head: true }).eq("tier", TIER).eq("free_page_state", "writing").not("first_page->>notBefore", "is", null)
    .gte("first_page->>startedAt", new Date(now.getTime() - FREE_PAGE.keptDays * DAY_MS).toISOString()).lt("first_page->>startedAt", asked);
  if (error !== null) throw new Error(`free-page.keptBefore: ${error.message}`);
  return count ?? 0;
}
