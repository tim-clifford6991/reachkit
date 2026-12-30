// SPEC §2 *The free first page*: reads the website, then writes its one page, inside the day's free budget.
// The row is the queue: a run claims it, keeps what it paid for, and a later run goes on from there.
import { CAPS, FREE_DAY_C, FREE_PAGE } from "@/lib/config/constants";
import { readFreeDaySpendCents } from "@/lib/costs/daily";
import { firstPage, type FirstPageStage } from "@/lib/first-page";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { isRunningTest } from "@/lib/test-customer/running";
import { isDated, nextDay, standingOf, withStage, type Standing } from "./standing";
import { askedAt, changeIdle, claimPage, holdPage, isHeld, keepPage, keptBefore, pageRowFor, type FlowRecord, type PageRow } from "./store";

/** A second try in one run starts only while the job has the time for it. */
const AGAIN_WITHIN_MS = 100_000;
/** Reads of a row that changes under a run, as the free reading of the website does, before the job's own retry. */
const CLAIM_READS = 8;

/** Reads the website at no cost while the visitor types their address. A run that starts meanwhile takes over, and this one stops. */
export async function readAhead(visit: { id: string; domain: string }): Promise<void> {
  const idle = async () => {
    const row = await pageRowFor(visit);
    return row !== null && row.state === "writing" && row.claimedAt === null && row.record.sentence === undefined ? row : null;
  };
  const first = await idle();
  // A website that did not load last time, or was in another language, is read again for its next visitor.
  const failed = first?.record.failure?.reason, again = failed === "site_unreadable" || failed === "other_language";
  if (first === null || (!again && (first.record.saved !== undefined || first.record.failure !== undefined))) return;
  let stages: FirstPageStage[] = [];
  const keep = async (part: { [K in keyof FlowRecord]?: FlowRecord[K] | undefined }) => {
    for (let row = await idle(); row !== null; row = await idle()) if (await changeIdle(row, { ...row.record, ...part })) return;
    throw new Error("free-page.readAhead: a run took over");
  };
  const read = await firstPage({
    scanId: first.scanId,
    website: visit.domain,
    upTo: "read",
    saved: null,
    // Whoever was asked what they sell stays asked until the website was read.
    save: (saved) => keep({ saved, failure: undefined }),
    onStage: async (stage) => keep({ stages: (stages = withStage(stages, stage)) }),
  });
  if (read.kind === "failed" && (read.reason === "site_unreadable" || read.reason === "other_language")) await keep({ failure: read });
}

/** Whether today's free budget has room for one more page; a kept one has only its share of the day. */
async function hasRoom(now: Date, kept: boolean): Promise<boolean> {
  const spent = await readFreeDaySpendCents(now);
  return spent !== null && spent + CAPS.FIRST_PAGE_C <= FREE_DAY_C * (kept ? FREE_PAGE.keptShare : 1);
}

/** Whether a new page would be kept for the next day. */
export const dayIsFull = async (now: Date): Promise<boolean> => !(await hasRoom(now, false));

/** Given up: a part of the last run may still be buying, so the next visitor waits that out too. */
const givenUp = () => ({ notBefore: new Date(Date.now() + FREE_PAGE.claimStaleMinutes * 60_000).toISOString() });

/** Writes the visitor's page where it is still owed, or only finds its questions, and says where it stands. */
export async function writePage(visit: { id: string; domain: string }, now: Date, upTo: "question" | "page" = "page"): Promise<Standing> {
  for (let read = 0; read < CLAIM_READS; read++) {
    const row = await pageRowFor(visit);
    if (row === null) {
      await holdPage(visit);
      continue;
    }
    const standing = standingOf(row), kept = standing.kind === "kept";
    if ((standing.kind !== "writing" && !kept) || isHeld(row, new Date())) return standing;
    if (kept) {
      if (standing.notBefore > now.toISOString()) return standing;
      if (Date.parse(askedAt(row)) < now.getTime() - FREE_PAGE.keptDays * DAY_MS) {
        await changeIdle(row, row.record, "refused");
        return { kind: "failed", reason: "gave_up" };
      }
      if (!isDated(await keptBefore(askedAt(row), now))) return standing;
    }
    // The test customer's page is a stored one: it costs the day nothing and waits for none of it.
    if (!(await isRunningTest(row.domain)) && !(await hasRoom(now, kept))) {
      const notBefore = nextDay(now);
      await changeIdle(row, { ...row.record, startedAt: askedAt(row), notBefore });
      return { kind: "kept", notBefore };
    }
    const token = await claimPage(row);
    if (token !== null) return run(row, token, visit, now, upTo);
  }
  throw new Error("free-page.writePage: the row kept changing");
}

async function run(row: PageRow, token: string, visit: { id: string; domain: string }, now: Date, upTo: "question" | "page"): Promise<Standing> {
  const startedMs = Date.now();
  const record: FlowRecord = { ...row.record, rev: (row.record.rev ?? 0) + 1, startedAt: row.record.startedAt ?? now.toISOString() };
  // What the last run ended with is over.
  delete record.notBefore;
  delete record.failure;
  // One write after another: two stages told together would otherwise overwrite each other's row.
  let last: Promise<unknown> = Promise.resolve();
  const keep = (part: Partial<FlowRecord>, end?: Parameters<typeof keepPage>[3]): Promise<void> => {
    Object.assign(record, part);
    const next = last.then(() => keepPage(row.scanId, token, { ...record }, end));
    last = next.catch(() => undefined);
    return next;
  };
  await keep({});
  for (let again = false; ; again = true) {
    const result = await firstPage({
      scanId: row.scanId,
      website: row.domain,
      ...(record.sentence === undefined ? {} : { sentence: record.sentence }),
      ...(record.picked === undefined ? {} : { pick: record.picked }),
      upTo,
      saved: record.saved ?? null,
      save: (saved) => keep({ saved }),
      onStage: (stage) => keep({ stages: withStage(record.stages ?? [], stage) }),
    }).catch((error: unknown) => {
      console.error(JSON.stringify({ event: "free_page_run_failed", scanId: row.scanId, detail: String(error) }));
      return null;
    });
    if (result === null) {
      // A part of it may still be buying, so the claim is not given back: it ends by itself, after any job has.
      const tries = (record.tries ?? 0) + 1;
      await (tries < FREE_PAGE.tries ? keep({ tries }) : keep({ tries, ...givenUp() }, "refused"));
      break;
    }
    if (result.kind === "page") {
      delete record.saved;
      await keep({ page: result.page }, "written");
      break;
    }
    if (result.kind === "question") {
      await keep({ choices: result.options }, "released");
      break;
    }
    if (result.kind !== "failed") throw new Error(`free-page.run: ended at ${result.kind}`);
    console.log(JSON.stringify({ event: "free_page_unwritten", scanId: row.scanId, reason: result.reason, why: result.why, cents: result.cents }));
    if (result.retry === "now" && !again && Date.now() - startedMs < AGAIN_WITHIN_MS) continue;
    const tries = (record.tries ?? 0) + 1;
    if (result.retry === "tomorrow") await keep({ failure: result, notBefore: nextDay(now) }, "released");
    else if (result.reason === "site_unreadable" || result.reason === "other_language" || result.reason === "no_question") await keep({ failure: result }, record.sentence === undefined ? "released" : "refused");
    else if (result.retry === "now" && tries < FREE_PAGE.tries) await keep({ failure: result, tries }, "released");
    else await keep({ failure: result, tries, ...givenUp() }, "refused");
    break;
  }
  const ended = await pageRowFor(visit);
  return ended === null ? { kind: "failed", reason: "gave_up" } : standingOf(ended);
}
