// The one start of a free pass: `POST /api/scan`, the retry and the correction all run theirs through it.
import { after } from "next/server";
import { TIMING } from "@/lib/config/constants";
import { finishScanLeftRunning } from "@/lib/scan/stuck";

/** Keeps the pass alive past the response, up to the route's `maxDuration`, and ends its row `time_ceiling` before the platform freezes it:
 *  a row left `running` is swept as a crash, which cools the domain down. A report stored in the last seconds still overwrites that ending.
 *  A pass that throws ends its row `failed` at once, so its network is not held until the sweep. `onNoReport` runs after either ending. */
export function startPipeline(scanId: string, requestStartedAt: number, run: () => Promise<unknown>, onNoReport?: () => Promise<unknown>): void {
  after(async () => {
    let left: "failed" | "time_ceiling" | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const budgetMs = (TIMING.platformCeilingS - TIMING.requestBudgetMarginS) * 1000 - (Date.now() - requestStartedAt);
    const budgetEnded = new Promise<"budget_ended">((resolve) => {
      timer = setTimeout(() => resolve("budget_ended"), budgetMs);
    });
    try {
      const outcome = await Promise.race([run(), budgetEnded]);
      if (outcome === "budget_ended") left = "time_ceiling";
    } catch (error: unknown) {
      left = "failed";
      logFailure("scan_start_failed", scanId, error);
    } finally {
      clearTimeout(timer);
    }
    if (left === null) return;
    // The sweep still finishes a row this write could not.
    await finishScanLeftRunning(scanId, left).catch((error: unknown) => logFailure("scan_left_running_unfinished", scanId, error));
    await onNoReport?.().catch((error: unknown) => logFailure("no_report_follow_up_failed", scanId, error));
  });
}

function logFailure(event: string, scanId: string, error: unknown): void {
  console.log(JSON.stringify({ event, scanId, because: error instanceof Error ? error.message : String(error) }));
}
