// The one reader and writer of `ops_events`: what the runtime log, held for under an hour, would lose, and the once-only claims.
import { after } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import type { ToolTag } from "@/lib/analytics/ref";
import type { HotOutcome } from "@/lib/hot/offer";
import type { OwedMail } from "@/lib/mail/unsent";
import type { Judged } from "@/lib/fact-changes/detect";
import type { FootprintRow } from "@/lib/market/footprint";
import type { SupplyLedger } from "@/lib/opportunities/derive/ledger";
import type { StoryOutcome } from "@/lib/scan/weekly/market-changes";

/** A calendar day, `YYYY-MM-DD`; a week is named by its Monday. */
type Day = string;
type ScanId = string;
type DraftId = string;
/** An error's class name or a short reason, never a message. */
type Reason = string;

/** Every kind, and what its `code` (at most 40 characters) and its `read` hold; an object is stored as JSON. */
interface OpsEvents {
  // Failures and outcomes the daily check, the digest or the owner's queries read.
  settings_read_failed: { code: Reason; read: string };
  after_report_failed: { code: Reason; read: ScanId };
  page_html_prune: { code: Reason; read: "fetches" };
  offer_place_failed: { code: `…${string}`; read: "offer_spots" };
  serp_unreadable: { code: "wrapped" | "empty"; read: `${string}/${string}` };
  research_claims_dropped: { code: Reason; read: { page: string; lost: string[] } };
  supply_pass: { code: ScanId; read: { tier: "deep" | "weekly"; added: number; derived: number | "not_run"; because?: string; spentCents?: number } & Partial<SupplyLedger> };
  /** The searches the week's judgement found nothing planned for: the next pass proposes them. */
  topics_missing: { code: ScanId; read: { searches: string[] } };
  /** `code` counts the days short; `read` names the sources that came up short. */
  supply_short: { code: string; read: string };
  draft_test: { code: Day; read: { key: string; publishDate: Day; outcome: string; draftId: DraftId | null; step?: string; cents: number } };
  /** `code` is the guard holding the page, or `released`. */
  publish_held: { code: string; read: DraftId };
  /** One answered check of a free tool: `code` is the day, `read` the tool, `at` that day's midnight; nothing of the visitor. */
  tool_used: { code: Day; read: ToolTag };
  /** The customer pressed *Read My Site Again Now*, at `at`: `code` is the UTC day, `read` the domain. */
  read_again: { code: Day; read: string };
  /** The first time a contact opened the page the owner sent them: `code` is its visit, `read` the day. */
  free_page_opened: { code: ScanId; read: Day };
  /** `code` is the step or source the test customer had no stored result for; `read` its domain. `test_customer_mail` keeps each mail's kind by its address. */
  test_customer_mail: { code: string; read: string };
  /** Monday's scan was asked for: `code` is its week, `read` the domain. */
  test_customer_monday: { code: Day; read: string };
  test_customer_unstored: { code: string; read: string };
  /** A checkout the owner started in Stripe's test mode: `code` is the test customer's domain, `read` the session's id. */
  test_checkout: { code: string; read: string };
  /** An address waits only on its secure connection, since `at`: `code` is its destination, `read` the host. */
  address_securing: { code: string; read: string };
  // Claims: one row per site and `code`, held by the unique index.
  /** `code` is the news event's key; no `outcome` until its topic landed or was refused. */
  hot_topic: { code: string; read: { day: Day; signal: string; at: string; outcome?: string } };
  hot_topic_failed: { code: ScanId; read: { key: string; because: string } };
  market_footprint: { code: "open"; read: FootprintRow };
  /** These two are written no more; the kinds stay while `ops_events_claim_idx` lists them. */
  week_recommitted: { code: Day; read: Day };
  week_replanned: { code: string; read: string };
  week_research: { code: Day; read: WeekResearch };
  /** `code` is `test:<date>:<n>`, `site:<day>:1` or `revalidate:<n>`; `read` the job key, or the domains cleared. */
  box_trigger: { code: string; read: { key: string } | { domains: string[] } };
  // Where a pass or a mail stands.
  market_changes_pass: { code: ScanId; read: { stories?: readonly StoryOutcome[]; events?: readonly HotOutcome[] } };
  /** The changed-fact check: reads up to `at` are judged; a page in `left` only up to its `to`, last asked, and failed, at `asked`. */
  facts_judged: { code: ScanId; read: Judged };
  /** A live page left as it is though a competitor's own page changed, and why: `code` is a hash of the two. */
  rival_change_held: { code: string; read: { draftId: DraftId; url: string; competitor: string; why: string } };
  /** `read` is `owed`, or why it was not sent. */
  monday_mail: { code: ScanId; read: string };
  /** `read` is the mail, `{name}/{subject id}/{occasion}`. */
  mail_try: { code: Reason; read: string };
  /** `code` is the mail's subject id. */
  mail_owed: { code: string; read: OwedMail };
  /** `read` is the occasion, `code` its short detail. */
  "owner-digest": { code: string; read: string };
  /** `code` is the instant the founders' extras were last read up to, or on older rows the day; `read` the id of the last digest row it listed. */
  "owner-digest-sent": { code: string; read: string };
}

/** What the week's commit read of its research. */
export interface WeekResearch {
  checked: number;
  met: number;
  at_margin: number;
  queued: number;
  /** The rows short, and how many lacked each part. */
  short: { rows: number; [part: string]: number };
  spares_met: number;
  spares_unchecked: number;
  spares_of: number;
  uncovered: number;
}

export type OpsKind = keyof OpsEvents;
type Code<K extends OpsKind> = OpsEvents[K]["code"];
type Read<K extends OpsKind> = OpsEvents[K]["read"];
type JsonKind = { [K in OpsKind]: Read<K> extends string ? never : K }[OpsKind];
/** A stored JSON `read` may be older than its shape, so each field is optional, and one that does not parse is `null`. */
type Held<K extends OpsKind> = K extends JsonKind ? Partial<Read<K>> | null : Read<K>;

const JSON_KINDS: Record<JsonKind, true> = {
  research_claims_dropped: true, supply_pass: true, topics_missing: true, draft_test: true, hot_topic: true, hot_topic_failed: true,
  market_footprint: true, week_research: true, box_trigger: true, market_changes_pass: true, mail_owed: true, facts_judged: true, rival_change_held: true,
};

const encoded = (read: unknown): string => (typeof read === "string" ? read : JSON.stringify(read));

function held<K extends OpsKind>(kind: K, read: string): Held<K> {
  if (!(kind in JSON_KINDS)) return read as Held<K>;
  try {
    return JSON.parse(read) as Held<K>;
  } catch {
    return null as Held<K>;
  }
}

/** A write past this is abandoned, so a slow database never holds the response open longer. */
const WRITE_DEADLINE_MS = 1_500;

/** A short class for the failure, never its message: the error's name. */
export function failureCode(error: unknown): string {
  return (error instanceof Error ? error.name : typeof error).slice(0, 40);
}

/** A screen read whose real failure is logged and recorded, then rethrown for its part's boundary; a redirect passes. */
export async function recorded<T>(work: Promise<T>, read: string, siteId: string | null = null): Promise<T> {
  try {
    return await work;
  } catch (error) {
    unstable_rethrow(error);
    console.warn(JSON.stringify({ event: "settings_read_failed", read, detail: String(error) }));
    void recordSettingsReadFailed(read, error, siteId);
    throw error;
  }
}

/** The reads one request saw fail; `cache` scopes it to the request, and outside one each call stands alone. */
const failedThisRequest = cache((): { reads: string[] } => ({ reads: [] }));

/** One row per request, naming every read that failed in it, written once the response is sent; outside a request
 *  scope it is written at once. Never rejects, and a failed write is only logged. */
export function recordSettingsReadFailed(read: string, error: unknown, siteId: string | null = null): Promise<void> {
  const failed = failedThisRequest();
  failed.reads.push(read);
  if (failed.reads.length > 1) return Promise.resolve();
  const write = () => recordOpsEvent("settings_read_failed", failed.reads.join(","), failureCode(error), siteId);
  try {
    after(write);
    return Promise.resolve();
  } catch {
    return write();
  }
}

/** One `ops_events` row, written the same way: started at once, never rejecting, a failure only logged. */
export function recordOpsEvent<K extends OpsKind>(kind: K, read: Read<K>, code: Code<K>, siteId: string | null = null): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = (async () => {
    const insert = events().insert({ kind, read: encoded(read), site_id: siteId, code });
    const { error: failed } = await Promise.race([
      insert,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("ops event write timed out")), WRITE_DEADLINE_MS);
      }),
    ]);
    if (failed !== null) throw new Error(failed.message);
  })()
    .catch((failure: unknown) => {
      console.warn(JSON.stringify({ event: "ops_event_write_failed", read: encoded(read), detail: String(failure) }));
    })
    .finally(() => clearTimeout(timer));
  try {
    // Keeps a serverless invocation alive until the write settles.
    after(write);
  } catch {
    // Outside a request scope there is nothing to keep alive; the write is already running.
  }
  return write;
}

type Stored = { id: number; at: string; site_id: string | null; code: string; read: string };
type Answer<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;
interface Query extends Answer<Stored[]> {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  neq(column: string, value: unknown): Query;
  in(column: string, values: readonly unknown[]): Query;
  like(column: string, pattern: string): Query;
  gte(column: string, value: unknown): Query;
  gt(column: string, value: unknown): Query;
  lt(column: string, value: unknown): Query;
  order(column: string, by: { ascending: boolean }): Query;
  limit(count: number): Query;
  range(from: number, to: number): Query;
  single(): Answer<Stored>;
}

const events = () => dbAdmin().from("ops_events");

interface Where<K extends OpsKind> {
  siteId?: string | readonly string[];
  code?: Code<K> | readonly Code<K>[];
  notCode?: Code<K>;
  codePrefix?: string;
  read?: Read<K>;
  /** An instant, inclusive. */
  since?: string;
  afterId?: number;
}

function matching(query: Query, kind: OpsKind, where: Where<OpsKind>): Query {
  let q = query.eq("kind", kind);
  if (where.siteId !== undefined) q = typeof where.siteId === "string" ? q.eq("site_id", where.siteId) : q.in("site_id", where.siteId);
  if (where.code !== undefined) q = typeof where.code === "string" ? q.eq("code", where.code) : q.in("code", where.code);
  if (where.notCode !== undefined) q = q.neq("code", where.notCode);
  if (where.codePrefix !== undefined) q = q.like("code", `${where.codePrefix}%`);
  if (where.read !== undefined) q = q.eq("read", encoded(where.read));
  if (where.since !== undefined) q = q.gte("at", where.since);
  if (where.afterId !== undefined) q = q.gt("id", where.afterId);
  return q;
}

export interface OpsEvent<K extends OpsKind> {
  readonly id: number;
  readonly at: string;
  readonly siteId: string | null;
  readonly code: Code<K>;
  readonly read: Held<K>;
}

/** The `kind` rows matching `where`, oldest first unless `newest`; `whole` reads past one request's rows, and so does a
 *  list of codes, in that order within each code. Throws when they cannot be read. */
export async function opsEvents<K extends OpsKind>(kind: K, where: Where<K>, take: { newest?: true; limit?: number; whole?: true } = {}): Promise<OpsEvent<K>[]> {
  const asked: Where<OpsKind> = where;
  const query = (code: Where<OpsKind>["code"]) => matching(events().select("id, at, site_id, code, read"), kind, { ...asked, code }).order("id", { ascending: take.newest !== true });
  const { data, error } = await (take.limit !== undefined ? query(asked.code).limit(take.limit) : Array.isArray(asked.code) ? everyRow(query, asked.code) : take.whole ? everyRow(() => query(asked.code)) : query(asked.code));
  if (error !== null) throw new Error(`ops_events read: ${error.message}`);
  return (data ?? []).map((row) => ({ id: row.id, at: row.at, siteId: row.site_id, code: row.code as Code<K>, read: held(kind, row.read) }));
}

/** Whether a `kind` row is held for the site with `code` as its key. */
export async function opsEventHeld<K extends OpsKind>(kind: K, siteId: string, code: Code<K>): Promise<boolean> {
  return (await opsEvents(kind, { siteId, code }, { limit: 1 })).length > 0;
}

/** The `read` of the site's `kind` row keyed `code`, or `null` where none is held. */
export async function opsEventRead<K extends OpsKind>(kind: K, siteId: string, code: Code<K>): Promise<Held<K> | null> {
  return (await opsEvents(kind, { siteId, code }, { newest: true, limit: 1 }))[0]?.read ?? null;
}

/** The `code` of the newest `kind` row whose `read` is this, or `null` where there is none. */
export async function latestOpsEventCode<K extends OpsKind>(kind: K, read: Read<K>): Promise<Code<K> | null> {
  return (await opsEvents(kind, { read }, { newest: true, limit: 1 }))[0]?.code ?? null;
}

interface NewEvent<K extends OpsKind> { code: Code<K>; read: Read<K>; siteId?: string | null; at?: string }

/** Writes `kind` rows in one insert, awaited because the caller stands on them. Throws when they were not written. */
export async function writeOpsEvents<K extends OpsKind>(kind: K, rows: NewEvent<K> | readonly NewEvent<K>[]): Promise<void> {
  // A key left out takes its column's default; one present and empty would not.
  const row = ({ code, read, siteId, at }: NewEvent<K>) => ({ kind, read: encoded(read), code, ...(siteId === undefined ? {} : { site_id: siteId }), ...(at === undefined ? {} : { at }) });
  const { error } = await events().insert(Array.isArray(rows) ? rows.map(row) : row(rows as NewEvent<K>));
  if (error !== null) throw new Error(`ops_events write: ${error.message}`);
}

/** Drops every `kind` row whose `read` is this, whichever site it names. */
export async function dropOpsEvents<K extends OpsKind>(kind: K, read: Read<K>): Promise<void> {
  const { error } = await matching(events().delete(), kind, { read });
  if (error !== null) throw new Error(`ops_events drop: ${error.message}`);
}

/** The day's claims are counted and this one inserted under one lock, so concurrent calls neither pass the cap nor send one
 *  key twice; `unclaimed` where the database gave no answer. */
export async function claimBoxTrigger(a: { siteId: string; code: string; key: string; at: Date; cap: number }): Promise<"claimed" | "held" | "capped" | "unclaimed"> {
  const read: Read<"box_trigger"> = { key: a.key };
  const { data, error } = await dbAdmin().rpc("box_trigger_claim", { p_site: a.siteId, p_code: a.code, p_read: encoded(read), p_at: a.at.toISOString(), p_cap: a.cap });
  return error !== null ? "unclaimed" : (data as "claimed" | "held" | "capped");
}

// Must equal the kind list of `ops_events_claim_idx`; a new kind needs a migration that rebuilds that index.
export const CLAIM_KINDS = ["hot_topic", "hot_topic_failed", "week_recommitted", "market_footprint", "week_replanned", "week_research"] as const satisfies readonly OpsKind[];
export type ClaimKind = (typeof CLAIM_KINDS)[number];

/** Postgres's unique-violation code: the index already holds the key. */
const DUPLICATE_KEY = "23505";

/** Writes a `kind` row for the site where none is held with `code` as its key, awaited because the row gates its
 *  caller; `false` where one already was. The unique index decides a race the read cannot see; the read stays so a
 *  claim is still checked while the index is not yet applied. */
export async function claimOpsEvent<K extends ClaimKind>(kind: K, siteId: string, code: Code<K>, read: Read<K>): Promise<boolean> {
  if (await opsEventHeld(kind, siteId, code)) return false;
  const { error } = await events().insert({ kind, read: encoded(read), site_id: siteId, code });
  if (error?.code === DUPLICATE_KEY) return false;
  if (error !== null) throw new Error(`ops_events claim: ${error.message}`);
  return true;
}

/** Drops the site's `kind` row keyed `code`, so a later run may claim it again. */
export async function releaseOpsEvent<K extends OpsKind>(kind: K, siteId: string, code: Code<K>): Promise<void> {
  const { error } = await events().delete().eq("kind", kind).eq("site_id", siteId).eq("code", code);
  if (error !== null) throw new Error(`ops_events release: ${error.message}`);
}

/** Writes the site's `kind` row keyed `code`, so the one read is this: a claim kind's held row is updated in place,
 *  any other kind's new row replaces the ones held before it. */
export async function replaceOpsEvent<K extends OpsKind>(kind: K, siteId: string, code: Code<K>, read: Read<K>): Promise<void> {
  if ((CLAIM_KINDS as readonly string[]).includes(kind)) {
    // `at` defaults only on insert, and `week_research`'s is read as the week's commit time; a duplicate key means another writer inserted first.
    const update = async () => {
      const { data, error } = await events().update({ read: encoded(read), at: new Date().toISOString() }).eq("kind", kind).eq("site_id", siteId).eq("code", code).select("id");
      if (error !== null) throw new Error(`ops_events replace: ${error.message}`);
      return (data ?? []).length > 0;
    };
    if (await update()) return;
    const { error } = await events().insert({ kind, read: encoded(read), site_id: siteId, code });
    if (error?.code === DUPLICATE_KEY && (await update())) return;
    if (error !== null) throw new Error(`ops_events replace: ${error.message}`);
    return;
  }
  const { data, error } = await events().insert({ kind, read: encoded(read), site_id: siteId, code }).select("id").single();
  if (error !== null) throw new Error(`ops_events replace: ${error.message}`);
  const dropped = await events().delete().eq("kind", kind).eq("site_id", siteId).eq("code", code).lt("id", data!.id);
  if (dropped.error !== null) throw new Error(`ops_events replace: ${dropped.error.message}`);
}
