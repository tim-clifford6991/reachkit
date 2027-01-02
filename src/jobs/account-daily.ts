// src/jobs/account-daily.ts — BUILD §11
//
// `account/maintenance`'s obligations that fall due once a day, each asked once a day in a step of its own. Like that
// tick it holds no rule, and is outside the kill switch's scope: a stop may not keep a hashed address past its two days.
import { DIGEST_HOUR_UTC } from "@/lib/config/constants";
import { mailResult, runObligations, type Obligation } from "./account-maintenance";
import { jobDaysPrune } from "./job-days";
import { CRONS } from "./schedule";
import type { EngineResult, JobDefinition, Outcome } from "./types";
import { vendorDayReading } from "./vendor-days";

/** As many batches of old page html as a day of 15-minute ticks emptied. */
const HTML_BATCHES = 96;

/** Batches of expired free pages a night: more than a day of requests, so the list always shrinks. */
const FREE_PAGE_BATCHES = 40;

/** Nothing asks again until tomorrow, so work that did not get done throws, and the platform retries its step. */
const orRetry = (handOff: (subject: string) => Promise<EngineResult>) => async (subject: string): Promise<EngineResult> => {
  const result = await handOff(subject);
  if ("degraded" in result) throw new Error(result.degraded);
  return result;
};
const nothingLeft = async (): Promise<EngineResult> => ({ done: true });

const NIGHT: readonly Obligation[] = Object.freeze([
  // What the vendors billed, a day and a month, for `npm run costs` and the credit warning.
  { name: "vendor-days", due: vendorDayReading.due, handOff: orRetry(vendorDayReading.handOff) },
  // The privacy page keeps a hashed network address and its limit counts for two days.
  { name: "hashes", due: () => import("@/lib/limits").then((l) => l.forgetOldHashes()).then(() => []), handOff: nothingLeft },
  // A customer's Google access is sealed under the root secret, so it is sealed again before a changed root's old one goes.
  { name: "google-access", due: () => import("@/lib/google/connection").then((g) => g.resealAll()).then(() => []), handOff: nothingLeft },
  // Each job's invocations and CPU a day are kept for a window, then deleted in one statement.
  { name: "job-days", due: jobDaysPrune, handOff: nothingLeft },
  // Raw page html is kept 30 days; the read's cost and its kept facts and text stay.
  { name: "page-html", due: async () => ((await (await import("@/lib/costs/ledger")).prunePageHtml()) ? ["more"] : []), handOff: nothingLeft, batches: HTML_BATCHES },
  // What a visitor gave the free page is kept for the time the privacy page says.
  { name: "free-pages", due: async () => ((await (await import("@/lib/free-page/forget")).forgetExpired(new Date())) ? ["more"] : []), handOff: nothingLeft, batches: FREE_PAGE_BATCHES },
  { name: "site-starts", due: async () => ((await (await import("@/lib/site-start")).forgetStarts(new Date())) ? ["more"] : []), handOff: nothingLeft, batches: FREE_PAGE_BATCHES },
  // SPEC §3: a customer's own name renews only once they have paid for the year, and never by itself.
  {
    name: "name-years",
    due: () => import("@/lib/account/billing").then((b) => b.namesDue(new Date())),
    handOff: orRetry(async (name) => (await import("@/lib/account/billing")).keepName(name, new Date())),
  },
  // SPEC §7: a live hosted page is read on Google every day until it is indexed.
  {
    name: "waiting-pages",
    due: () => import("@/lib/publish/destinations/hosted/search-engines").then((s) => s.sitesOnGoogle()),
    handOff: async (siteId: string, startedMs: number): Promise<EngineResult> => {
      await (await import("@/lib/publish/destinations/hosted/search-engines")).readWaitingPages({ siteId, now: new Date(), startedMs });
      return { done: true };
    },
  },
]);

async function accountsDueWinback(): Promise<readonly string[]> {
  const { accountsDueWinback: due } = await import("@/lib/mail/retention");
  return due(new Date());
}

async function winBack(userId: string): Promise<EngineResult> {
  const { sendWinback } = await import("@/lib/mail/retention");
  const outcome = await sendWinback(userId);
  return outcome.sent ? { done: true } : mailResult(outcome.kind, outcome.reason);
}

/** The day whose owner digest may be due: from its hour on, until the day's claim is taken. */
async function ownerDigestDue(): Promise<readonly string[]> {
  const { ownerDigestDue: due } = await import("@/lib/mail/ops/incident");
  return due(new Date());
}

/** Sends the day's one owner digest with the week's section; one not accepted is a degradation, which its step retries. */
async function sendOwnerDigest(day: string): Promise<EngineResult> {
  const { sendOwnerDigest: send } = await import("@/lib/mail/ops/incident");
  const { marketWeekSection } = await import("@/lib/scan/weekly/market-digest");
  const now = new Date();
  return (await send(day, now, () => marketWeekSection(now))) ? { done: true } : { degraded: "owner-digest-not-sent" };
}

/** The mails, once `morning` has come. */
const mails = (morning: Date): readonly Obligation[] => [
  // SPEC §8: the win-back 30 days after access ended, re-decided at send time.
  { name: "win-back", after: morning, due: accountsDueWinback, handOff: orRetry(winBack) },
  // SPEC §3: a paid name whose owner is still unknown is asked about once, then told to us.
  {
    name: "name-owners",
    due: () => import("@/lib/account/billing").then((b) => b.ownersMissing(new Date())),
    handOff: orRetry(async (id) => (await import("@/lib/account/billing")).askForOwner(id, new Date())),
  },
  // SPEC §3: a bought name is switched off unless its owner confirms the registrar's mail, so they are reminded until they have.
  {
    name: "name-confirmations",
    due: () => import("@/lib/account/billing").then((b) => b.confirmationsOpen()),
    handOff: orRetry(async (id) => (await import("@/lib/account/billing")).checkConfirmation(id, new Date())),
  },
  // The owner's one operations mail a day: what was stored since the last, and the week's section.
  { name: "owner-digest", due: ownerDigestDue, handOff: orRetry(sendOwnerDigest) },
];

export const accountDaily: JobDefinition = {
  id: "account/daily",
  trigger: { kind: "cron", cron: CRONS["account/daily"] },
  idempotencyKey: [],
  concurrency: [{ limit: 1 }],
  async run(input): Promise<Outcome> {
    // Ten past, so a wake a moment early is still inside the digest's hour.
    const morning = new Date(input.now);
    morning.setUTCHours(DIGEST_HOUR_UTC, 10, 0, 0);
    return runObligations([...NIGHT, ...mails(morning)], input);
  },
};
