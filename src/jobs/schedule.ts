// src/jobs/schedule.ts — every cron, written once: the job files run it and `/api/health` judges by it, without loading a job.
import { DRAFT_TICK_MINUTE, MAINTENANCE_TICK_MINUTES } from "@/lib/config/constants/costs";
import type { JobDefinition, JobId } from "./types";

/** An hourly tick decides due-ness per row or per site, so its minute only keeps it off the other jobs' database reads. */
export const CRONS = {
  "draft/generate": `${DRAFT_TICK_MINUTE} * * * *`,
  // On the hour, when veto windows end.
  "publish/retry": "0 * * * *",
  "weekly/refresh": "41 * * * *",
  "lead/nurture": "26 * * * *",
  "account/maintenance": `*/${MAINTENANCE_TICK_MINUTES} * * * *`,
  // Just after the UTC day turns: a day's vendor bill is one opening balance less the next.
  "account/daily": "10 0 * * *",
  // A re-score after a deploy starts within the hour.
  "scan/rescore": "7 * * * *",
} as const satisfies Partial<Record<JobId, string>>;

export const CRON_JOBS: readonly Pick<JobDefinition, "id" | "trigger">[] = (Object.keys(CRONS) as (keyof typeof CRONS)[]).map(
  (id) => ({ id, trigger: { kind: "cron", cron: CRONS[id] } })
);
