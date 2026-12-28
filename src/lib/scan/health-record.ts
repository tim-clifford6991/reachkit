// A paid pass's health, checked and kept on its own row (`scans.health`): the last thing a deep, weekly or re-measuring pass does,
// after its rivals are re-checked and topics derived, so the market read is the one it leaves in force. The checks are `./health.ts`'s.
// It never throws and never changes the pass: unrecorded health stays null, which no reader calls unhealthy.
import { dbAdmin, type Json } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { checkHealth, failingChecks, parseHealth, type ScanHealth, type SerpReads } from "./health";
import type { PromptsSection, StoredReport } from "./report";

/** The ledger's names for a Google SERP read: organic results and AI Mode, a SERP endpoint under the same request bound. */
export const SERP_SOURCES = ["serp/google/organic", "serp/google/ai_mode"] as const;

/** A failed call's kind, read out of the row's stored failure. */
const FAILURE_KIND = "payload->>vendorFailure";

/** The SERP reads one pass's ledger rows hold; a row is a call that reached the vendor, so a search asked twice is two reads. `null` where unreadable: the check then fails nothing. */
export async function serpReadsOf(scanId: string): Promise<SerpReads | null> {
  const { data, error } = await dbAdmin().from("fetches")
    .select(`failure:${FAILURE_KIND}`)
    .eq("scan_id", scanId)
    .in("source", SERP_SOURCES);
  if (error !== null || data === null) return null;
  return { reads: data.length, timeouts: data.filter((row) => row.failure === "timeout").length };
}

export async function recordPassHealth(a: {
  scanId: string;
  siteId: string;
  domain: string;
  report: StoredReport;
  /** Whether this pass asks the tracked prompts: the onboarding pass asks none and states no rate. */
  asksPrompts: boolean;
  /** Whether the pass's supply step threw: named among the failing, while the measured checks stand. */
  supplyFailed?: boolean;
}): Promise<ScanHealth | null> {
  try {
    const [{ readSiteMarket }, { samplesOf }] = await Promise.all([import("@/lib/market/infer/stored"), import("./weekly/prompts")]);
    const [market, serp, knowledgePages] = await Promise.all([
      readSiteMarket(a.siteId).then((read) => read?.stored.current ?? null),
      serpReadsOf(a.scanId).catch(() => null),
      import("@/lib/site-profile/knowledge/store")
        .then(({ readStoredKnowledge }) => readStoredKnowledge(a.domain))
        .then((stored) => stored.pages.length)
        .catch(() => null),
    ]);
    const section = a.report.prompts;
    const health = checkHealth({
      market,
      samples: a.asksPrompts ? (section === undefined ? [] : samplesOf(section)) : null,
      serp,
      knowledgePages,
      at: new Date(),
    });
    const { error } = await dbAdmin().from("scans").update({ health: health as unknown as Json }).eq("id", a.scanId);
    if (error !== null) throw new Error(error.message);
    console.log(
      JSON.stringify({
        event: "pass_health",
        scanId: a.scanId,
        siteId: a.siteId,
        failing: [...failingChecks(health).map((result) => result.check), ...(a.supplyFailed === true ? ["supply"] : [])],
      })
    );
    return health;
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "pass_health_failed",
        scanId: a.scanId,
        because: error instanceof Error ? error.message : String(error),
      })
    );
    return null;
  }
}

/** The tracked prompts' answers of the site's newest pass that asked them and whose health was recorded and passed,
 *  so a pass still running, or one a check failed on, is never read. Its wider questions are left out: one worded here is no search to write for. `null` where there is none or the read fails. */
export async function healthyPrompts(siteId: string): Promise<PromptsSection | null> {
  try {
    const { data } = await dbAdmin().from("scans")
      .select("health, prompts:report->prompts")
      .eq("site_id", siteId)
      .not("health", "is", null)
      .order("created_at", { ascending: false })
      .limit(8);
    const passed = (row: { health: unknown }) => parseHealth(row.health) !== null && failingChecks(parseHealth(row.health)).length === 0;
    const asked = (row: { prompts: PromptsSection | null }) => Array.isArray(row.prompts?.asked) && Array.isArray(row.prompts.answers);
    const section = ((data ?? []) as { health: unknown; prompts: PromptsSection | null }[]).find((row) => passed(row) && asked(row))?.prompts ?? null;
    return section === null ? null : { ...section, asked: section.asked.filter((prompt) => prompt.wider !== true) };
  } catch {
    return null;
  }
}

/**
 * The ids of one site's passes since `since` that a check failed on: the
 * passes the headline numbers are not read from. Degrades to none — a read
 * that fails hides no pass.
 */
export async function unhealthyScans(a: { siteId: string; since: string }): Promise<ReadonlySet<string>> {
  try {
    const { data, error } = await dbAdmin().from("scans")
      .select("id, health")
      .eq("site_id", a.siteId)
      .gte("created_at", a.since)
      .not("health", "is", null);
    if (error !== null || data === null) return new Set();
    return new Set(data.filter((row) => typeof row.id === "string" && failingChecks(parseHealth(row.health)).length > 0).map((row) => row.id));
  } catch {
    return new Set();
  }
}

/** One pass a check failed on, as the Monday owner digest lists it. */
export interface UnhealthyPass {
  scanId: string;
  domain: string;
  failing: readonly { check: string; detail: string }[];
}

/** Every pass created in `[from, to)` that a check failed on, oldest first. */
export async function unhealthyPassesBetween(a: { from: string; to: string }): Promise<UnhealthyPass[]> {
  const { data, error } = await everyRow(() =>
    dbAdmin().from("scans").select("id, domain, created_at, health").gte("created_at", a.from).lt("created_at", a.to).not("health", "is", null).order("id")
  );
  if (error !== null) throw new Error(`unhealthyPassesBetween: ${error.message}`);
  return (data ?? [])
    .filter((row) => !isTestCustomer(row.domain))
    .sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))
    .flatMap((row) => {
      const failing = failingChecks(parseHealth(row.health));
      return failing.length === 0
        ? []
        : [{ scanId: row.id, domain: row.domain, failing: failing.map((result) => ({ check: result.check, detail: result.detail })) }];
    });
}
