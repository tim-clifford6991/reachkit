import { rankedFreePages } from "../../src/lib/opportunities/free-page";
import { fromStored } from "../../src/lib/presentation/generated";
import type { StoredReport } from "../../src/lib/scan/report";

/** The first page an older report was stored with: its best right-sized target, or none. */
export function storedPageOf(report: StoredReport): StoredReport["freePage"] {
  const ranked = rankedFreePages(report);
  const best = ranked[0];
  if (best === undefined) return null;
  const keyword = best.targetQuery ?? "";
  return {
    opportunityId: `${report.scanId}:${best.targetRef}`,
    title: fromStored("questions.wording", keyword),
    slug: fromStored("opportunities.proposed_slug", best.targetRef),
    target: { keyword, volume: best.volume === null || best.volume.kind === "unmeasured" ? 0 : best.volume.value },
    beats: best.evidence.family === "write" ? (best.evidence.rival?.domain ?? null) : null,
    format: best.type,
    totalPages: ranked.length,
  } as StoredReport["freePage"];
}
