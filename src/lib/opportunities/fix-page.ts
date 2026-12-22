// SPEC §9 (#690) — a `fix_page`'s readiness, and its retirement.
//
// **Readiness**: a fix changes a page on the customer's own site, which no
// destination reaches, so it is never ready. It is an instruction: no day is
// given to one.
//
// **Retirement**: "Fixing one drops it next Monday." A week's scan that
// checked the page and found every named check passing marks the row
// `done` — whoever fixed it.
import type { StoredReport } from "@/lib/scan/report";
import { pageFixesCleared } from "./verdicts/evaluate";
import { readOpportunity } from "./row";
import { opportunityStore } from "./store";
import { isResting, type Opportunity, type PageFix } from "./types";

function fixOf(o: Opportunity): { pageUrl: string; issues: readonly PageFix[] } | null {
  return o.evidence.family === "fix" && "issues" in o.evidence
    ? { pageUrl: o.evidence.pageUrl, issues: o.evidence.issues }
    : null;
}

/** Retires the open fixes a report shows cleared, and records why the rest are not ready. */
export async function assessFixPages(
  siteId: string,
  a: { report: StoredReport | null; now?: Date }
): Promise<{ done: number }> {
  const now = a.now ?? new Date();
  const store = opportunityStore();
  const open = await store.openFixPages(siteId);
  if (open.length === 0) return { done: 0 };

  let done = 0;
  for (const row of open) {
    const opportunity = readOpportunity(row);
    const fix = fixOf(opportunity);
    if (fix === null) continue;

    if (a.report !== null) {
      const cleared = pageFixesCleared(
        a.report.siteIssues,
        fix.issues,
        fix.pageUrl,
        a.report.verdict.measuredAt
      );
      if (cleared !== null && cleared.kind !== "unmeasured" && cleared.value) {
        await store.markDone(opportunity.id);
        done += 1;
        continue;
      }
    }

    // SPEC §7 (D26): a fix whose draft was stopped or skipped rests like any other topic.
    const reason = isResting(opportunity, now) ? "resting" : "destination_cannot_address";
    if (opportunity.ready || opportunity.unreadyReason !== reason) {
      await store.setReadiness(opportunity.id, reason);
    }
  }
  return { done };
}
