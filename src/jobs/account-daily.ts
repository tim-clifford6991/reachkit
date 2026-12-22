// src/jobs/account-daily.ts — BUILD §11
//
// `account/maintenance`'s obligations that fall due once a day, each asked once a day in a step of its own. Like that
// tick it holds no rule, and is outside the kill switch's scope: a stop may not keep a hashed address past its two days.
import { accountsDueWinback, ownerDigestDue, sendOwnerDigest, winBack, type EngineResult } from "@/jobs/engine";
import { runObligations, type Obligation } from "./account-maintenance";
import { jobDaysPrune } from "./job-days";
import type { JobDefinition, Outcome } from "./types";
import { vendorDayReading } from "./vendor-days";

/** Just after the UTC day turns: a day's vendor bill is one opening balance less the next. */
export const DAILY_CRON = "10 0 * * *";

/** As many batches of old page html as a day of 15-minute ticks emptied. */
const HTML_BATCHES = 96;

/** Nothing asks again until tomorrow, so work that did not get done throws, and the platform retries its step. */
const orRetry = (handOff: (subject: string) => Promise<EngineResult>) => async (subject: string): Promise<EngineResult> => {
  const result = await handOff(subject);
  if ("degraded" in result) throw new Error(result.degraded);
  return result;
};
const nothingLeft = async (): Promise<EngineResult> => ({ done: true });

const NIGHT: readonly Obligation[] = Object.freeze([
  // What the vendors billed, a day and a month, beside the ledger's estimate on the owner's cost page.
  { name: "vendor-days", due: vendorDayReading.due, handOff: orRetry(vendorDayReading.handOff) },
  // The privacy page keeps a hashed network address and its limit counts for two days.
  { name: "hashes", due: () => import("@/lib/limits").then((l) => l.forgetOldHashes()).then(() => []), handOff: nothingLeft },
  // Each job's invocations and CPU a day are kept for a window, then deleted in one statement.
  { name: "job-days", due: jobDaysPrune, handOff: nothingLeft },
  // Raw page html is kept 30 days; the read's cost and its kept facts and text stay.
  { name: "page-html", due: async () => ((await (await import("@/lib/costs/ledger")).prunePageHtml()) ? ["more"] : []), handOff: nothingLeft, batches: HTML_BATCHES },
]);

/** The mails, once `morning` has come. */
const mails = (morning: Date): readonly Obligation[] => [
  // SPEC §8: the win-back 30 days after access ended, re-decided at send time.
  { name: "win-back", after: morning, due: accountsDueWinback, handOff: orRetry(winBack) },
  // The owner's one operations mail a day: what was stored since the last, and the week's section.
  { name: "owner-digest", due: ownerDigestDue, handOff: orRetry(sendOwnerDigest) },
];

export const accountDaily: JobDefinition = {
  id: "account/daily",
  trigger: { kind: "cron", cron: DAILY_CRON },
  idempotencyKey: [],
  concurrency: [{ limit: 1 }],
  async run(input): Promise<Outcome> {
    const { DIGEST_HOUR_UTC } = await import("@/lib/mail/ops/incident");
    // Ten past, so a wake a moment early is still inside the digest's hour.
    const morning = new Date(input.now);
    morning.setUTCHours(DIGEST_HOUR_UTC, 10, 0, 0);
    return runObligations([...NIGHT, ...mails(morning)], input);
  },
};
