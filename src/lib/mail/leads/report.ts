// SPEC §8: the free-scan sequence's `report` mail, sent at capture because the report is stored and costs nothing to send.
import { env } from "@/lib/config/env";
import { shownLimitingOf } from "@/lib/measure/verdict";
import { copy } from "@/lib/presentation/copy";
import { SCORE_BANDS } from "@/lib/presentation/bands";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { sendEmail } from "../send";
import { buildReport, type ReportFacts } from "../templates/report";
import { leadStore } from "./store";

/** The report's first-screen figures at this moment, by the rules its own chips use: a count over no search is not drawn. */
export function reportFacts(report: StoredReport): ReportFacts {
  const reading = report.verdict.scoreAndBand;
  const { aiAnswers: ai, presence } = report;
  return {
    domain: report.domain,
    score: reading.kind === "unmeasured" ? reading : { ...reading, value: reading.value.score },
    band: reading.kind === "unmeasured" ? null : SCORE_BANDS[reading.value.band],
    google: presence === null || presence.measuredSearches === 0 ? null : { n: presence.you.top10Count, of: presence.measuredSearches },
    ai: ai === null || ai.answeredSearches === 0 ? null : { n: ai.customerCitations, of: ai.answeredSearches },
    limiting: reading.kind === "unmeasured" ? null : shownLimitingOf(report.verdict),
  };
}

/** Never throws; `false` where there is no stored report or the send did not go. `event` is the scan, so a double submit shares one vendor key. */
export async function mailReport(a: { scanId: string; email: string; event: string }): Promise<boolean> {
  const read = await leadStore().scanReport(a.scanId);
  if (!read.ok || read.report === null) return false;
  let report: StoredReport;
  try {
    report = readStoredReport(read.report);
  } catch {
    return false;
  }

  const mail = buildReport({
    facts: reportFacts(report),
    href: new URL(`/scan/${encodeURIComponent(report.domain)}`, env.NEXT_PUBLIC_APP_URL).toString(),
    removalAddress: copy("removal.address"),
    issues: report.siteIssues,
    freePage: report.freePage !== null,
  });
  const result = await sendEmail({
    kind: "report",
    to: a.email,
    subject: mail.subject,
    subjectVars: mail.subjectVars,
    preheader: mail.preheader,
    blocks: mail.blocks,
    reason: mail.reason,
    reasonVars: mail.reasonVars,
    event: a.event,
  });
  return result.sent;
}
