// BUILD §4.3: a site's first pass is `runScan` at the weekly tier with `first`, with no stages, ceiling or cost arithmetic of its own.
// It adds what onboarding needs: the founder's stage on `sites.setup_stage`, because the job and the progress route run in different processes, and the release latch.
// A failed stage write is swallowed: the paid pass matters more than a briefly stale step.
// The pass's measurements become supply here (`deriveForPass`), not in the tier-blind pipeline, under the same `DEEP` cap and row cost. Zero proposals is legal, never faked.
import { FIRST_DRAFT_STAGE, firstPageWritten, markSteps, type OnboardingStage } from "../deep/progress";
import { WEEK_RESEARCH } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { sendOnboardingMails } from "@/lib/mail/onboarding";
import type { SiteMarket } from "@/lib/market/infer/stored";
import { cachedRivalRows, deriveForPass, planFirstWeek } from "@/lib/opportunities";
import { claimOnboardingPass, reportSupplyFailed, runScan, spendOnStoredReport } from "../run";
import { passRunning } from "../pass/row";
import type { ScanStatus } from "../store";
import { readSiteCategory } from "../site-category";
import { releaseToApp, type ReleaseReason } from "../deep/release";

/** The pass's end state, as a release reason. Three of the latch's four
 *  triggers are exactly this map; the fourth (`deadline`) is the read
 *  path's and never passes through here. */
export function reasonFor(status: ScanStatus): ReleaseReason {
  if (status === "done") return "completed";
  if (status === "degraded") return "degraded";
  return "failed";
}

/** Endings the next hourly run tries again: research still out, a vendor's refusal, a run that broke. */
const LATER = /^first-draft:(?:generate:(?:research_pending|vendor_funds)\b|error:)/;

/** What the first draft's ending says of its page: written, waiting for an hourly run, or neither. */
export function pageLeft(first: unknown): "finished" | "waiting" | null {
  if (typeof first !== "object" || first === null) return null;
  if ("done" in first) return "finished";
  return "degraded" in first && LATER.test(String(first.degraded)) ? "waiting" : null;
}

/** The stage a founder is shown and the instant it began (`sites.setup_stage_times`), stamped as it happens so the screen never composes a duration from its own clock.
 *  Merged, never replaced, and kept after the closing `stage = null`; `reset` clears it at a pass's start so two passes' timings never mix. */
async function recordStage(
  siteId: string,
  stage: OnboardingStage | null,
  opts: { reset?: boolean } = {}
): Promise<void> {
  try {
    const client = dbAdmin();
    // Read-modify-write: the pass is the row's only writer, so there is no
    // second hand to race with.
    const times = opts.reset === true ? {} : await stageTimes(siteId);
    const entered =
      stage === null ? times : { ...times, [stage]: new Date().toISOString() };
    await client
      .from("sites")
      .update({ setup_stage: stage, setup_stage_times: entered })
      .eq("id", siteId);
  } catch (error) {
    console.warn(
      JSON.stringify({ event: "setup_stage_not_recorded", siteId, stage, detail: String(error) })
    );
  }
}

/** Runs one named piece of the pass durably, where the caller has a way
 *  to (the job's steps), and inline where it has none. Each piece's answer
 *  is plain data, so a piece already done is not run again on a retry. */
export type PassStep = <T>(name: string, body: () => Promise<T>) => Promise<T>;

const inline: PassStep = (_name, body) => body();

/** Runs one founder's onboarding pass and releases them, in job steps (the pass, its opportunities, each part of the first draft, the release),
 *  so none must fit the whole onboarding and a later retry does not re-buy the pass.
 *  The release is written whatever the pass ended as; if the deadline latched first, the first writer wins. */
export async function runFirstPass(a: {
  siteId: string;
  domain: string;
  /** Onboarding work after the scan and before the release (the first draft), in the pass's own steps, with how it ended for the log: the release clears the side panel, so it waits for the first page. A throw never holds the release. */
  beforeRelease?: (step: PassStep) => Promise<unknown>;
  step?: PassStep;
  /** A pass measured again now: its row is already running, so the onboarding row is not claimed again and the request's stage stands until the pipeline's first. */
  remeasure?: boolean;
}): Promise<{ scanId: string; status: ScanStatus; reason: ReleaseReason }> {
  const step = a.step ?? inline;

  const before = await step("site-before", async () => (await import("@/lib/market/infer/stored")).readSiteMarket(a.siteId).catch(() => null));
  const result = await step("deep-pass", () => measure(a));
  // Nothing was measured, so no research is bought and no release or mail goes twice.
  if (result.scanId === "") return { scanId: "", status: result.status, reason: reasonFor(result.status) };
  // The address was corrected while this pass measured the old one: the corrected address's pass describes, plans and releases the site.
  const stopped = { scanId: result.scanId, status: result.status, reason: reasonFor(result.status) };
  const again = () => step("re-measure", () => measureAgain({ ...a, scanId: result.scanId, before }));
  if (await step("address-moved", () => addressMoved(a))) return again().then(() => stopped);

  // The pages the pass read become the knowledge base, one small call a page, on the pass's money; a failed read costs the base, never the pass.
  await step("knowledge-base", async () => {
    try {
      await spendOnStoredReport({ scanId: result.scanId, tier: "weekly", first: true }, async ({ cost }) => {
        const { buildKnowledge } = await import("@/lib/site-profile/knowledge/build");
        await buildKnowledge(cost, { siteId: a.siteId, domain: a.domain });
      });
    } catch (error) {
      console.log(
        JSON.stringify({
          event: "site_knowledge_failed",
          scanId: result.scanId,
          because: error instanceof Error ? error.message : String(error),
        })
      );
    }
    return null;
  });

  // The pass's measurements become supply, on the pass's own money and
  // under its own cap, from the report the first step stored. A derivation
  // that throws is logged: zero proposals is legal, never faked (§4.3).
  await step("opportunities", async () => {
    // A pass of the website this site left may have planned after the customer corrected it.
    await (await import("@/lib/opportunities/leave-website")).leaveWebsite(a.siteId).catch((error: unknown) => console.warn(JSON.stringify({ event: "website_not_left", siteId: a.siteId, detail: String(error) })));
    await afterFirstReport({ scanId: result.scanId, siteId: a.siteId, domain: a.domain, remeasure: a.remeasure === true });
    return null;
  });

  // The first week is researched like Monday's. Its best rows' own SERPs are posted now, so the voice step
  // and the first draft hide the queue's minutes; a row still queued at the commit is committed queued, never short.
  // Research never holds the release: a step that fails is logged and the week is committed from what is held.
  const week = { siteId: a.siteId, scanId: result.scanId }, held = <T>(body: () => Promise<T[]>) => body().catch((error: unknown) => (console.warn(JSON.stringify({ event: "first_week_research_failed", siteId: a.siteId, detail: String(error) })), []));
  const unjudged = (error: unknown) => (console.warn(JSON.stringify({ event: "first_week_unjudged", siteId: a.siteId, detail: String(error) })), null);
  const judged = await step("first-week-topics", async () => (await import("./commit")).judgeFirstWeek({ ...week, now: new Date() })).catch(unjudged);
  if (judged !== null) await step("first-week-topics-store", async () => (await import("@/lib/opportunities/judge")).storeTopics(judged)).catch(unjudged);
  const rows = await step("first-week-research", () => held(async () => (await import("./commit")).postFirstWeek({ ...week, now: new Date() })));

  await step("voice", async () => {
    // Seed the customer's voice from the pass's paid voice so the first draft is written in it; never over the founder's own edit, and a failure costs a voice, never the release.
    try {
      const { adoptVoiceText } = await import("@/lib/site-profile");
      await adoptVoiceText({ siteId: a.siteId, domain: a.domain });
    } catch {
      // Settings and the next weekly refresh read it again.
    }
    return null;
  });

  const { checkWeekResearch } = await import("@/lib/generate/research-queue");
  const checks: Awaited<ReturnType<typeof checkWeekResearch>> = [];
  for (let n = 0; n * WEEK_RESEARCH.batch < rows.length; n++) checks.push(...(await step(`first-week-check-${n}`, () => held(() => checkWeekResearch({ ...week, rows: rows.slice(n * WEEK_RESEARCH.batch, (n + 1) * WEEK_RESEARCH.batch), now: new Date() })))));

  if (await step("address-moved-before-draft", () => addressMoved(a))) return again().then(() => stopped);
  let first: unknown = null;
  if (a.beforeRelease !== undefined) {
    await step("first-draft-stage", async () => (await recordStage(a.siteId, FIRST_DRAFT_STAGE), null));
    first = await a.beforeRelease(step).catch((error: unknown) => String(error));
  }
  const reason = await step("release", async () => {
    console.log(JSON.stringify({ event: "first_draft", siteId: a.siteId, outcome: first }));
    // After the first draft, which commits from its own date where it ran, reading the same checks from the cache,
    // so Plan has a week before the first evening either way. Never holds the release.
    try {
      await planFirstWeek(a.siteId, new Date(), new Map(checks));
      await (await import("./commit")).recordFirstWeek({ siteId: a.siteId, now: new Date(), rows, checks });
    } catch (error) {
      console.warn(JSON.stringify({ event: "first_week_not_planned", siteId: a.siteId, detail: String(error) }));
    }

    const released = reasonFor(result.status);
    // Before the release, so a screen that hears the pass ended hears how. A pass that fell short, or wrote no page for good, leaves no steps.
    try {
      const page = pageLeft(first);
      if (released === "completed" && page !== null) await markSteps({ siteId: a.siteId, as: page, remeasure: a.remeasure === true });
      // A re-check that wrote the page an earlier pass was still waiting for.
      if (page === "finished") await firstPageWritten(a.siteId);
    } catch (error) {
      console.warn(JSON.stringify({ event: "setup_steps_not_marked", siteId: a.siteId, detail: String(error) }));
    }
    await releaseToApp({ siteId: a.siteId, reason: released });
    // The pass is over, so no step is under way. Cleared rather than left
    // pointing at `scoring`, which would read as "still scoring" to anyone
    // who asked after the release.
    await recordStage(a.siteId, null);
    return released;
  });

  // Setup may have finished before the pass did; the mail is claimed once per site, so a re-measure sends nothing.
  await step("onboarding-mail", async () => {
    await sendOnboardingMails(a.siteId);
    return null;
  });

  await again();

  return { scanId: result.scanId, status: result.status, reason };
}

/** A pass the customer's change overtook, and a first pass a ceiling stopped or that failed, is measured again once, so neither waits for Monday.
 *  A first pass spend stopped, or that never reached this step, is the maintenance tick's (`passesOwed`). A failure here never fails the pass. */
async function measureAgain(a: { siteId: string; domain: string; scanId: string; remeasure?: boolean; before: SiteMarket | null }): Promise<null> {
  const { remeasureChanged, remeasureCutShort } = await import("../deep/remeasure");
  const start = await remeasureChanged(a)
    .then((changed) => changed ?? (a.remeasure === true ? null : remeasureCutShort(a)))
    .catch((error: unknown) => String(error));
  if (start !== null) console.log(JSON.stringify({ event: "first_pass_remeasured", siteId: a.siteId, start }));
  return null;
}

/** What a first pass does with its stored report, on its own money: rivals re-checked, topics derived and pruned, health recorded last.
 *  One function, so `npm run pass -- --replay` runs the same steps in the same order. Never throws. */
export async function afterFirstReport(a: {
  scanId: string;
  siteId: string;
  domain: string;
  remeasure: boolean;
}): Promise<void> {
  try {
    await spendOnStoredReport({ scanId: a.scanId, tier: "weekly", first: true }, async ({ report, cost }) => {
      // The rivals, re-checked from this pass's own answers before anything is derived against them.
      const { recheckRivalsOf } = await import("../market-conclusion");
      await recheckRivalsOf({ siteId: a.siteId, domain: a.domain, cost, report, at: new Date() });
      // A free page already on the customer's website is live before the week is planned, so no topic is planned over it.
      await (await import("@/lib/free-page/live")).settleOnOwnSite(a.siteId, new Date()).catch((error: unknown) => console.warn(JSON.stringify({ event: "free_page_not_looked_for", siteId: a.siteId, detail: String(error) })));
      let supplyFailed = false;
      try {
        await deriveForPass(cost, {
          tier: "deep",
          siteId: a.siteId,
          report,
          // Onboarding's pass runs on a payment that has just cleared, so
          // the gate is answered `true` here and never guessed at inside
          // the engine.
          hasActiveAccess: true,
          rivalRows: cachedRivalRows(a.siteId),
        });
      } catch (error) {
        supplyFailed = true;
        throw error;
      } finally {
        // The pass checks its own health last, against the rivals it leaves in force; only a re-measure asks the tracked prompts. Never throws.
        const { recordPassHealth } = await import("../health-record");
        await recordPassHealth({ scanId: a.scanId, siteId: a.siteId, domain: a.domain, report, asksPrompts: a.remeasure, supplyFailed });
      }
    });
  } catch (error) {
    await reportSupplyFailed({ scanId: a.scanId, siteId: a.siteId }, error);
  }
}

/** The pass's first step: the row, the category and the one pipeline. */
async function measure(a: {
  siteId: string;
  domain: string;
  remeasure?: boolean;
}): Promise<{ scanId: string; status: ScanStatus }> {
  if (!(await stillPaid(a.siteId))) return { scanId: "", status: "failed" };
  // A pass for an address the site has since left buys nothing: the address the customer corrected is the one measured.
  if (await addressMoved(a)) {
    // Setup sends the corrected address a pass of its own; a website changed in Settings while this one was queued has none.
    if (a.remeasure === true) await measureAddress({ siteId: a.siteId, domain: (await siteAddress(a.siteId))! });
    return { scanId: "", status: "failed" };
  }
  if (a.remeasure !== true) {
    // The row setup claimed, or claimed now at the address setup committed; the pass adopts it and inserts no second. A throw is the job's to retry.
    // A second send after the pass ended finds its own row ended, whatever re-measure runs beside it: it resets no stage and buys nothing.
    if (!(await passRunning(await claimOnboardingPass({ siteId: a.siteId, domain: a.domain })))) {
      await measureAddress(a);
      return { scanId: "", status: "failed" };
    }
    // Cleared here, not on the first stage, so this file need not name the pipeline's stage order. A re-measure's request already cleared them and wrote its stage.
    await recordStage(a.siteId, null, { reset: true });
  }

  // The category the founder confirmed at setup is the one the market is searched on; none stored, the pass seeds from the profile.
  const category = await readSiteCategory(a.siteId);

  return runScan({
    domain: a.domain,
    siteId: a.siteId,
    tier: "weekly",
    first: true,
    ...(category === undefined ? {} : { category }),
    // A re-measure also asks the site's tracked buyer prompts, so the mention rate does not wait for Monday.
    ...(a.remeasure === true ? { asksTrackedPrompts: true } : {}),
    onStage: (stage) => recordStage(a.siteId, stage),
  });
}

/** The one access gate, asked again when a queued pass starts: access may have ended, or the account gone, since it was sent.
 *  A refused pass closes its row and stage, so nothing reads it as under way. A gate that cannot be read throws, and the job retries. */
async function stillPaid(siteId: string): Promise<boolean> {
  const { accessCause } = await import("@/lib/account/billing");
  const cause = await accessCause(siteId);
  if (cause === "active") return true;
  // A site deleted while its pass was queued has no access to read, and a retry would find none either.
  if (cause === "unreadable" && (await siteAddress(siteId)) !== undefined) throw new Error(`first pass: could not read the access of ${siteId}`);
  console.log(JSON.stringify({ event: "first_pass_refused", siteId, cause }));
  const last = await (await import("../deep/remeasure")).latestPass(siteId);
  if (last?.status === "running") await (await import("../stuck")).finishScanLeftRunning(last.id);
  await recordStage(siteId, null);
  return false;
}

/** Where the site's newest pass was for another address, this one is measured again now, on a fresh row, inside the day's caps. */
async function measureAddress(a: { siteId: string; domain: string }): Promise<void> {
  const { latestPass, startRemeasure } = await import("../deep/remeasure");
  const last = await latestPass(a.siteId);
  if (last?.domain === a.domain) return;
  // A pass still claimed for the address left has not begun measuring and stops at its own check; its row would hold this one.
  if (last?.status === "running") await (await import("../stuck")).finishScanLeftRunning(last.id);
  console.log(JSON.stringify({ event: "first_pass_address_corrected", siteId: a.siteId, start: await startRemeasure({ siteId: a.siteId, domain: a.domain, owed: true }) }));
}

/** The site's address now. A failed read throws: the job retries rather than measure a stale address. */
async function siteAddress(siteId: string): Promise<string | null | undefined> {
  const { data, error } = await dbAdmin().from("sites").select("domain").eq("id", siteId).limit(1);
  if (error) throw new Error(`first pass: could not read the site's address: ${error.message}`);
  return data?.[0]?.domain;
}

/** Whether the site now stands at another address than the one this pass was sent for. */
async function addressMoved(a: { siteId: string; domain: string }): Promise<boolean> {
  const domain = await siteAddress(a.siteId);
  return domain !== undefined && domain !== a.domain;
}

/** The row's recorded entries, or an empty map where the column has none
 *  and where it could not be read — an unreadable map is not a claim that
 *  a stage took no time, and the screen draws nothing for a stage it has
 *  no instant for. */
async function stageTimes(siteId: string): Promise<Record<string, string>> {
  try {
    const client = dbAdmin();
    const { data } = await client
      .from("sites")
      .select("setup_stage_times")
      .eq("id", siteId)
      .limit(1);
    return (data?.[0]?.setup_stage_times ?? {}) as Record<string, string>;
  } catch {
    return {};
  }
}

