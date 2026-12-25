// BUILD §4.3: the release notice, one sentence projected from the site's newest report, never a stored flag.
// Derived each time, so it stops once a later pass makes a complete report current, with nothing to clear.
// It states what could not be measured; a complete report with zero opportunities yields `null`.
import type { CopyKey } from "@/lib/presentation/copy";
import { marketTooSmall, stoppedOnCeiling } from "../market-floor";
import { homeWasProtection } from "../challenged";
import { lastPass } from "./pass-end";
import { oneScan, readSiteReport, REPORT_VERSION, siteScan } from "../report";
import type { StoredReport } from "../report";

/** What the notice reads of the current report: whether it finished, and the twelve. */
type ReportStatus = Pick<StoredReport, "complete" | "stoppedReason" | "questions">;
type StatusRow = Pick<StoredReport, "domain" | "complete" | "stoppedReason" | "questions"> & { version: unknown; onPage: StoredReport["onPage"]["kind"]; at: string };

// Paths of this version's blob; any other is answered as `readSiteReport` answers it.
const STATUS_COLUMNS =
  "version:report->version,domain:report->>domain,complete:report->complete,stoppedReason:report->>stoppedReason,questions:report->questions," +
  "onPage:report->onPage->>kind,at:report->onPage->>at";

/** The current report narrowed to `ReportStatus`, as `readSiteReport` reads it, without moving the whole blob, which runs past 100 KB. */
async function readCurrentStatus(a: { siteId: string; domain: string }): Promise<ReportStatus | null> {
  const row = (await siteScan<StatusRow>(STATUS_COLUMNS, a.siteId, a.domain)) ?? (await oneScan<StatusRow>(STATUS_COLUMNS, "domain", a.domain));
  if (row === undefined) return null;
  if (row.version !== REPORT_VERSION) return readSiteReport(a);
  return {
    complete: row.complete && !(await homeWasProtection({ domain: row.domain, onPage: { kind: row.onPage, at: new Date(row.at) } })),
    stoppedReason: row.stoppedReason,
    // Its dates stay strings: the notice reads only its kind and length.
    questions: row.questions,
  };
}

/**
 * The one sentence that travels with the founder into the app, or `null`
 * when there is nothing to say.
 *
 * Three arms:
 *   - no current report at all → the measurement did not complete
 *   - a report that stopped short of complete → that it did
 *   - a complete report → `null`, however empty its findings are
 */
export async function releaseNotice(a: { siteId: string; domain: string }): Promise<{ key: CopyKey } | null> {
  const report = await readCurrentStatus(a);

  if (report === null || report.stoppedReason === "failed") {
    return { key: "setup.release.incomplete" };
  }

  // A ceiling stopped the pass before it finished reading the market: never blamed on the category, and "still checking" only while another pass is claimed.
  if (stoppedOnCeiling(report.stoppedReason)) {
    if ((await lastPass(a.siteId))?.kind !== "running") return { key: "setup.release.incomplete" };
    return { key: "setup.release.measuring" };
  }

  // The market was read and was too small to plan a page from: its own sentence, not a measurement failure.
  if (marketTooSmall(report.questions)) {
    return { key: "setup.release.market-too-small" };
  }

  if (report.complete && report.stoppedReason === "complete") return null;

  return { key: "setup.release.unmeasured" };
}
