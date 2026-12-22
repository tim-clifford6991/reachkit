// The one start of a free pass: `POST /api/scan`, the retry and the correction all run theirs through it.
import { after } from "next/server";
import { TIMING } from "@/lib/config/constants";
import { finishScanLeftRunning } from "@/lib/scan/stuck";

/** Keeps the pass alive past the response, up to the route's `maxDuration`, and ends its row `time_ceiling` before the platform freezes it:
 *  a row left `running` is swept as a crash, which cools the domain down. A report stored in the last seconds still overwrites that ending. */
export function startPipeline(scanId: string, requestStartedAt: number, run: () => Promise<unknown>): void {
  after(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const budgetMs = (TIMING.platformCeilingS - TIMING.requestBudgetMarginS) * 1000 - (Date.now() - requestStartedAt);
    const budgetEnded = new Promise<"budget_ended">((resolve) => {
      timer = setTimeout(() => resolve("budget_ended"), budgetMs);
    });
    try {
      const outcome = await Promise.race([run(), budgetEnded]);
      if (outcome === "budget_ended") await finishScanLeftRunning(scanId, "time_ceiling");
    } catch (error: unknown) {
      console.log(JSON.stringify({ event: "scan_start_failed", scanId, because: error instanceof Error ? error.message : String(error) }));
    } finally {
      clearTimeout(timer);
    }
  });
}
