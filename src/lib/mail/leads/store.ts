// BUILD §4.2 — the one place this feature reaches Postgres. Suites drive
// `tests/mail/leads/memory-store.ts`, which mirrors the partial unique index on `(lower(email),
// domain)`, the whole enforcement of one sequence per address and domain; `patchLead` reports it as
// `conflict: true`.
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { isDomainRemoved } from "@/lib/scan/removal";
import { oneScan } from "@/lib/scan/report";

/** Four lifetimes plus a stop. Set when a sequence is created; every later value is terminal. */
export type SequenceState = "waiting" | "running" | "finished" | "dropped" | "stopped";

/** The two owed things, each written-but-unsent state, and the terminal state where neither arrived. */
export type FirstPageState = "pending" | "written" | "sent" | "notice_sent" | "abandoned";

/** The one cause read and written; older rows with other causes stay in the table and are never read. */
const OPT_OUT = "opt_out";

/** A free report's written free page, on its scan. */
export interface ScanFirstPage {
  readonly title: string;
  readonly markdown: string;
}

export interface LeadRow {
  readonly id: string;
  readonly scan_id: string;
  readonly email: string;
  readonly domain: string;
  readonly converted_at: string | null;
  readonly sequence_state: SequenceState | null;
  readonly sequence_started_at: string | null;
  readonly next_touch_at: string | null;
  readonly touch_count: number;
  readonly dropped_at: string | null;
  readonly page_delivered_at: string | null;
  readonly first_page_state: FirstPageState;
  readonly first_page_first_attempt_at: string | null;
  readonly first_page_attempts: number;
  readonly first_page_failure: string | null;
  /** Each deadline mail sent to this lead, with when: `{ open: "<iso>" }`; each touch skipped unsent, as `skip2`; each weekly mail, as `weekchatgpt`; and each checkout mail, as `checkout<opened ms>`. */
  readonly deadline_mails: Readonly<Record<string, string>>;
  /** Captured by the free first page's own flow (`src/lib/free-page`): its page and its mails are that flow's. */
  readonly flow?: true;
}

/** What the deadline mails read of a lead: its notes, its marks, and when its report was scanned. */
export type DeadlineLead = Pick<
  LeadRow,
  "id" | "email" | "domain" | "converted_at" | "sequence_state" | "sequence_started_at" | "next_touch_at" | "touch_count" | "page_delivered_at" | "first_page_state" | "deadline_mails" | "flow"
> & { readonly scanned_at: string };

/** Every column a caller writes. `email` and `domain` are written once at capture; `scan_id` is the row's identity. */
export interface LeadPatch {
  readonly sequence_state?: SequenceState;
  readonly sequence_started_at?: string | null;
  readonly next_touch_at?: string | null;
  readonly touch_count?: number;
  readonly dropped_at?: string | null;
  readonly page_delivered_at?: string | null;
  readonly first_page_state?: FirstPageState;
  readonly first_page_first_attempt_at?: string | null;
  readonly first_page_attempts?: number;
  readonly first_page_failure?: string | null;
  readonly deadline_mails?: Readonly<Record<string, string>>;
}

/** Nothing throws: an unreadable store is a different fact from an empty one, and collapsing them mails someone who opted out. */
export interface LeadStore {
  /** `known` where the address already has its lead on the scan, as a second press at the same moment finds. */
  insertLead(a: {
    scanId: string;
    email: string;
    domain: string;
  }): Promise<{ ok: true; id: string; known?: true } | { ok: false }>;

  /** A lead whose own scan is not a free one is answered on its domain's public scan, where it has one. */
  readLead(id: string): Promise<{ ok: true; lead: LeadRow | null } | { ok: false }>;

  /** `conflict` is the unique index refusing a second sequence: a legal outcome, never retried. */
  patchLead(
    id: string,
    patch: LeadPatch
  ): Promise<{ ok: true } | { ok: false; conflict: boolean }>;

  /** Leads in any given sequence state; `null` selects rows never sequenced. */
  leadsInSequenceState(
    states: readonly (SequenceState | null)[]
  ): Promise<{ ok: true; leads: readonly LeadRow[] } | { ok: false }>;

  leadsInFirstPageState(
    states: readonly FirstPageState[]
  ): Promise<{ ok: true; leads: readonly LeadRow[] } | { ok: false }>;

  /** The leads captured on any of these scans' reports, whatever their sequence. */
  leadsOfScans(scanIds: readonly string[]): Promise<{ ok: true; leads: readonly LeadRow[] } | { ok: false }>;

  leadsForAddress(email: string): Promise<{ ok: true; leads: readonly LeadRow[] } | { ok: false }>;

  /** Marks `mail` on the lead at `at` where it is unmarked; a conditional update, so two runs cannot both take it. */
  claimDeadlineMail(lead: Pick<LeadRow, "id" | "deadline_mails">, mail: string, at: string): Promise<{ ok: true; claimed: boolean } | { ok: false }>;

  /** Puts the lead's marks back while `mail` still holds this run's `at`. */
  releaseDeadlineMail(lead: Pick<LeadRow, "id" | "deadline_mails">, mail: string, at: string): Promise<{ ok: boolean }>;

  /** Every lead whose report finished, and the domains of test sites, which get no deadline mail. */
  deadlineAudience(): Promise<{ ok: true; leads: readonly DeadlineLead[]; testDomains: readonly string[] } | { ok: false }>;

  /** Whether the domain's report was taken down, so nothing more is sold on it. */
  isRemoved(domain: string): Promise<{ ok: true; removed: boolean } | { ok: false }>;

  isSuppressed(email: string): Promise<{ ok: true; suppressed: boolean } | { ok: false }>;

  /** Idempotent: a second opt-out succeeds, and an older row of another cause becomes an opt-out. */
  addSuppression(email: string): Promise<{ ok: true } | { ok: false }>;

  /** A free scan's report blob, untyped. `null` with no report, or on a paid scan. */
  scanReport(scanId: string): Promise<{ ok: true; report: unknown } | { ok: false }>;

  /** A free scan's written free page, or `null` where it has none. */
  scanFirstPage(scanId: string): Promise<{ ok: true; page: ScanFirstPage | null } | { ok: false }>;

}

/** SPEC §5: the search the free page of the scan a site was bought from was written for, or `null`. A failed read is no
 *  page, because the search only orders the first week and never holds it up. */
export async function freePageSearch(siteId: string): Promise<string | null> {
  const { data, error } = await dbAdmin().from("sites").select("scans!sites_provisioned_from_scan_id_fkey(id, tier, free_page_state, target:report->freePage->target)").eq("id", siteId).limit(1);
  const scan = error ? null : data?.[0]?.scans;
  if (scan?.tier === "first_page") return (await import("@/lib/free-page/store")).finishedPage(scan.id).then((page) => page?.question ?? null, () => null);
  return scan?.free_page_state === "written" ? ((scan.target as { keyword?: string } | null)?.keyword ?? null) : null;
}

const LEAD_COLUMNS =
  "id, scan_id, email, domain, converted_at, sequence_state, sequence_started_at, next_touch_at, touch_count, dropped_at, page_delivered_at, first_page_state, first_page_first_attempt_at, first_page_attempts, first_page_failure, deadline_mails, scans(tier)";

/** A stored lead as the flows read it. */
function leadOf<T extends { scans: { tier: string } | null }>({ scans, ...lead }: T): Omit<T, "scans"> & { flow?: true } {
  return { ...lead, ...(scans?.tier === "first_page" ? { flow: true as const } : {}) };
}

/** A report exists to buy from (`src/lib/account/checkout/origin.ts`). */
const FINISHED_SCANS = ["done", "degraded"] as const;

/** Postgres' unique-violation class: the unique index, reported as an outcome, not a failure. */
const UNIQUE_VIOLATION = "23505";

/** The id of the domain's public report. */
const publicScan = (domain: string): Promise<{ ok: true; scanId: string | null } | { ok: false }> =>
  oneScan<{ id: string }>("id", "domain", domain).then((scan) => ({ ok: true, scanId: scan?.id ?? null }), () => ({ ok: false }));

export function supabaseLeadStore(): LeadStore {
  return {
    async insertLead(a) {
      const { data, error } = await dbAdmin()
        .from("leads")
        .insert({
          scan_id: a.scanId,
          email: a.email,
          domain: a.domain,
          first_page_state: "pending",
        })
        .select("id");
      if (error?.code === UNIQUE_VIOLATION) {
        const held = await dbAdmin().from("leads").select("id").eq("scan_id", a.scanId).eq("email", a.email).limit(1);
        return held.data?.[0] === undefined ? { ok: false } : { ok: true, id: held.data[0].id, known: true };
      }
      if (error) return { ok: false };
      const row = data?.[0];
      return row === undefined ? { ok: false } : { ok: true, id: row.id };
    },

    async readLead(id) {
      const { data, error } = await dbAdmin()
        .from("leads")
        .select(LEAD_COLUMNS)
        .eq("id", id)
        .limit(1);
      if (error) return { ok: false };
      if (data[0] === undefined) return { ok: true, lead: null };
      const tier = data[0].scans.tier, lead = leadOf(data[0]);
      const free = tier === "free" || lead.flow ? { ok: true as const, scanId: null } : await publicScan(lead.domain);
      return free.ok ? { ok: true, lead: { ...lead, scan_id: free.scanId ?? lead.scan_id } as LeadRow } : { ok: false };
    },

    async patchLead(id, patch) {
      const { error } = await dbAdmin().from("leads").update(patch).eq("id", id);
      if (!error) return { ok: true };
      return { ok: false, conflict: error.code === UNIQUE_VIOLATION };
    },

    async claimDeadlineMail(lead, mail, at) {
      const { data, error } = await dbAdmin()
        .from("leads")
        .update({ deadline_mails: { ...lead.deadline_mails, [mail]: at } })
        .eq("id", lead.id)
        .is(`deadline_mails->>${mail}`, null)
        .select("id");
      return error ? { ok: false } : { ok: true, claimed: (data?.length ?? 0) > 0 };
    },

    async releaseDeadlineMail(lead, mail, at) {
      const { error } = await dbAdmin().from("leads").update({ deadline_mails: lead.deadline_mails }).eq("id", lead.id).eq(`deadline_mails->>${mail}`, at);
      return { ok: !error };
    },

    async leadsInSequenceState(states) {
      const named = states.filter((state): state is SequenceState => state !== null);
      const wantsNull = states.some((state) => state === null);
      const { data: leads } = await everyRow(() => {
        const query = dbAdmin().from("leads").select(LEAD_COLUMNS);
        return (wantsNull && named.length === 0 ? query.is("sequence_state", null) : query.in("sequence_state", named)).order("id");
      });
      return leads === null ? { ok: false } : { ok: true, leads: leads.map(leadOf) as LeadRow[] };
    },

    async leadsInFirstPageState(states) {
      const { data: leads } = await everyRow(() => dbAdmin().from("leads").select(LEAD_COLUMNS).in("first_page_state", states).order("id"));
      return leads === null ? { ok: false } : { ok: true, leads: leads.map(leadOf) as LeadRow[] };
    },

    async leadsOfScans(scanIds) {
      const { data, error } = await dbAdmin().from("leads").select(LEAD_COLUMNS).in("scan_id", scanIds);
      return error ? { ok: false } : { ok: true, leads: (data ?? []).map(leadOf) as LeadRow[] };
    },

    async leadsForAddress(email) {
      const { data, error } = await dbAdmin()
        .from("leads")
        .select(LEAD_COLUMNS)
        .eq("email", email);
      if (error) return { ok: false };
      return { ok: true, leads: (data ?? []).map(leadOf) as LeadRow[] };
    },

    async deadlineAudience() {
      // Narrow on purpose: no page body, and the scan's status and age through its foreign key, never its report.
      const { data: rows } = await everyRow(() =>
        dbAdmin()
          .from("leads")
          .select("id, email, domain, converted_at, sequence_state, sequence_started_at, next_touch_at, touch_count, page_delivered_at, first_page_state, deadline_mails, scans!inner(created_at, tier)")
          .in("scans.status", FINISHED_SCANS)
          .order("id")
      );
      if (rows === null) return { ok: false };
      const sites = await dbAdmin().from("sites").select("domain").eq("is_test", true);
      if (sites.error) return { ok: false };
      return {
        ok: true,
        leads: rows.map((row) => ({ ...leadOf(row), scanned_at: row.scans.created_at }) as DeadlineLead),
        testDomains: (sites.data ?? []).flatMap((site) => site.domain?.toLowerCase() ?? []),
      };
    },

    async isRemoved(domain) {
      return isDomainRemoved(domain).then((removed) => ({ ok: true as const, removed }), () => ({ ok: false as const }));
    },

    async isSuppressed(email) {
      const { data, error } = await dbAdmin()
        .from("email_suppressions")
        .select("email")
        .eq("email", email)
        .eq("cause", OPT_OUT)
        .limit(1);
      if (error) return { ok: false };
      return { ok: true, suppressed: (data ?? []).length > 0 };
    },

    async addSuppression(email) {
      // An upsert on the primary key, so an old opt-out link is safe to press twice and an older cause never outranks the opt-out.
      const { error } = await dbAdmin()
        .from("email_suppressions")
        .upsert({ email, cause: OPT_OUT }, { onConflict: "email" });
      return error ? { ok: false } : { ok: true };
    },

    async scanReport(scanId) {
      const { data, error } = await dbAdmin()
        .from("scans")
        .select("report")
        .eq("id", scanId)
        .eq("tier", "free")
        .limit(1);
      if (error) return { ok: false };
      return { ok: true, report: data?.[0]?.report ?? null };
    },

    async scanFirstPage(scanId) {
      const { data, error } = await dbAdmin()
        .from("scans")
        .select("free_page_state, free_page_title, free_page_markdown")
        .eq("id", scanId)
        .eq("tier", "free")
        .limit(1);
      if (error) return { ok: false };
      const row = data?.[0];
      const { free_page_state: state, free_page_title: title, free_page_markdown: markdown } = row ?? {};
      return { ok: true, page: state !== "written" || title == null || markdown == null ? null : { title, markdown } };
    },
  };
}

let store: LeadStore | null = null;

/** Built lazily, so importing this module constructs no database client. */
export function leadStore(): LeadStore {
  if (store === null) store = supabaseLeadStore();
  return store;
}
