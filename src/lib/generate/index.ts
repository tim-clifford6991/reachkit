// BUILD §8 · SPEC §7 (D41) — the generation engine's public entry point.
//
// Everything a caller outside `src/lib/generate/` may use, and nothing
// else. The individual rule modules, the model steps and the store port are
// internal: a caller that reached them could queue a page the checks never
// saw.
//
// `generateDayPage` is the whole of what the `draft/generate` job calls. It
// is where the day's page is assembled end to end, in D41's five stages:
//
//   1. **decide** — the week the weekly pass committed supplies the
//      opportunity planned for the date (`pageForDay`, issue 1559), or
//      nothing when the week holds none: supply is the cap. Its type is read
//      off the row (`typeTheResearchFills`), one of seven;
//   2. **context pack** — the knowledge base and the founder's answers, the
//      market, the site's pages, its own passages and what the research step
//      read (`pipeline/pack.ts`), inside the one `CAP_DRAFT` context;
//   3–4. **write** and **check**, with the one fix call (`pipeline/index.ts`);
//   5. **publish** is the publishing engine's, behind the veto window.
//
//   * a draft the checks stopped is skipped in one move (`stopPage`) and its
//     topic rests until the site's next weekly commit;
//   * a stopped draft or a customer's stop does not cost its day (D26):
//     the day's loop (`src/jobs/engine.ts`) writes the next topic (`pageForDay`), each call here being one topic's;
//   * a short pack writes the planned page with what it holds; only a
//     comparison with no first-hand evidence for a product it names writes
//     no row and rests its topic.
import { plannedTopic } from "@/lib/opportunities/plan";
import {
  opportunityById,
  pageForDay,
  queueForDraft,
  restTopic,
  type Opportunity,
} from "@/lib/opportunities";
import type { StoredReport } from "@/lib/scan/report";
import type { CostContext } from "@/lib/costs";
import { PIPELINE } from "@/lib/config/constants";
import { pageTypeOf } from "@/lib/opportunities/page-type";
import { intentFor } from "@/lib/opportunities/intent";
import { GAVE_UP, openDayCost } from "./cost";
import { readRecordedRules, stops } from "./record";
import { dayTypes, researchFor } from "./research-queue";
import { dayInputs } from "./day-inputs";
import { rivalsAnswer } from "./day-refresh";
import type { LinkTarget } from "./links/select";
import { generateDraft, type GenerateOutcome } from "./pipeline";
import { buildPack, readPack, type ContextPack, type PackMeasurements } from "./pipeline/pack";
import { meetsStandard, researchedAs } from "./standard";
import { generatePageFix } from "./pipeline/page-fix";
import type { FixNote } from "./pipeline/repair";
import type { MarketResearch } from "./pipeline/research";
import { localDay, siteZone } from "@/lib/scan/weekly/week";
import { DraftDateTaken, PageStopped, generateStore, type LeftPage, type SiteFacts } from "./store";
import { inTest } from "./test-draft";
import { recentFacts, storedChanges } from "@/lib/hot/detect";

export type { GroundedFact, HardRule, RuleFailure, SiteRuleInputs } from "./rules/types";

export { type BatteryOutcome } from "./rules";

export { type ClaimVerdict } from "./claims/check";
export { claimRecheckOutstanding, outstandingMatch } from "./claims/outstanding";
export { sweepOutstandingRechecks, type SweepOutcome } from "./claims/sweep";
export { type Recovery } from "./claims/recovery";

export { type GenerateOutcome } from "./pipeline";
export { type PipelineStep } from "./pipeline";
export { type ContextPack } from "./pipeline/pack";
export { type Template } from "./templates";
export { PageStopped, setGenerateStore, type GenerateStore, type LeftPage } from "./store";

/** Why a day has no page. Every arm is a fact, and none of them is a
 *  sentence: the calendar's own module owns the words. */
export type DayPageOutcome =
  | { ok: true; draftId: string }
  | { ok: false; because: "no_site" }
  | { ok: false; because: "no_scan" }
  /** SPEC §7: a date holds at most one asset, and this one already has its
   *  draft — the first draft's kickoff wrote it, or a tick ran twice.
   *  Reached two ways (issue 886): the read below, which is what saves a
   *  second delivery's model calls, and `drafts_one_per_site_per_date`,
   *  which decides two deliveries that both read no row. */
  | { ok: false; because: "already_drafted" }
  /** §7: supply is the cap. Nothing was invented to fill the day. */
  | { ok: false; because: "no_opportunity" }
  | { ok: false; because: "customer_stop"; cents?: number } // The customer stopped the page while it was written: nothing was saved. `cents`: what a topic with no row spent, which no draft names.
  /** A page owed its fix whose row, site, report or topic is gone. */
  | { ok: false; because: "no_draft" }
  | {
      ok: false;
      because: "rules";
      draftId: string | null;
      attempts: number;
      /** The rules that stopped the last attempt and the sentences that broke
       *  them, where the run that stopped it held them (issue 1187). */
      stopped?: readonly FixNote[];
      /** Why it had no fix call, where the budget or the clock is why. */
      stop?: Extract<GenerateOutcome, { reason: "rules" }>["stop"];
    }
  | { ok: false; because: "step_failed"; draftId: string | null; step: string; cents?: number }
  /** Its research is still on the vendor's queue: no row and no rest, and the next tick asks again. */
  | { ok: false; because: "research_pending" }
  /** A vendor refused the page's research or a model call for lack of credit. */
  | { ok: false; because: "vendor_funds" }
  | { ok: false; because: "fix_owed"; draftId: string }; // Its write step had no room for its fix call (`fixOwedPage`).

type NoPage = Extract<DayPageOutcome, { because: "no_site" | "no_scan" | "already_drafted" | "no_opportunity" }>;

/** What a day's page needs before any topic is read: the site, no page yet
 *  on the date, and a scan to ground it. */
async function dayReady(siteId: string, publishDate: string): Promise<NoPage | { ok: true; site: SiteFacts; report: StoredReport }> {
  const store = generateStore();
  const site = await store.siteFacts(siteId);
  if (site === null) return { ok: false, because: "no_site" };
  // Issue 886: the tick that delivers this twice stops here, before the first paid call. The read is not the whole
  // protection — two deliveries running together both pass it — so the row is unique in the database too.
  if (await store.draftOnDate(siteId, publishDate)) return { ok: false, because: "already_drafted" };
  // §8: "the day's page is generated the evening before from the freshest scan." No scan, no measured pages — and no
  // measured pages is no grounded fact, which §8 leaves no way around.
  const report = await store.latestReport(siteId);
  if (report === null) return { ok: false, because: "no_scan" };
  return { ok: true, site, report };
}

/** D41's decide stage alone, at 0¢: the topic the day's page is written on, or why the day has none. A topic whose rival
 *  check fails is rested and the next taken here, so the research asked next is the written topic's; `rested` names them. `tried` is what this attempt already ended. */
export async function decideDayPage(a: { siteId: string; publishDate: string; now: Date; tried?: readonly string[] }): Promise<(NoPage | { ok: true; opportunityId: string }) & { rested?: string[] }> {
  const ready = await dayReady(a.siteId, a.publishDate);
  if (!ready.ok) return ready;
  let first = inTest() ? (await plannedTopic(a.siteId, a.publishDate, a.now)).topic : await pageForDay(a.siteId, a.publishDate, a.now, a.tried);
  if (inTest()) return first === null ? { ok: false, because: "no_opportunity" } : { ok: true, opportunityId: first.id };
  const rested: string[] = [];
  while (first !== null && !(await rivalsAnswer(ready, first))) {
    await restTopic(first.id, a.now, { zone: ready.site.timeZone });
    rested.push(first.id);
    first = await pageForDay(a.siteId, a.publishDate, a.now, a.tried);
  }
  return { ...(first === null ? { ok: false, because: "no_opportunity" } : { ok: true, opportunityId: first.id }), rested };
}

/** #813: a write call that did not answer is tried once more. D41's one fix call is the pipeline's own, not one. */
const MAX_AUTOMATIC_ATTEMPTS = 2;

/** One topic's page for the date: the day's loop draws the next one where this ends without a page. */
export async function generateDayPage(a: {
  siteId: string;
  /** The site-local calendar date the page is for. */
  publishDate: string;
  /** The run's due hour, which a topic's rest is counted from. */
  now?: Date;
  /** Set where it is not the attempt's first topic, so it has only what the date's cap has left (`openDayCost`). */
  further?: number | undefined;
  /** The day's topic as `decideDayPage` chose it, where a step of its own did. */
  opportunityId?: string;
}): Promise<DayPageOutcome> {
  const now = a.now ?? new Date();
  const startedAt = Date.now();
  const ready = await dayReady(a.siteId, a.publishDate);
  if (!ready.ok) return ready;
  const { site, report } = ready;

  // The week's page for the date, after a 0¢ check that it still stands — never a re-ranking of the open pool (issue 1559).
  const opportunity = a.opportunityId === undefined ? await pageForDay(a.siteId, a.publishDate, now) : await opportunityById(a.opportunityId);
  if (opportunity === null) return { ok: false, because: "no_opportunity" };

  try {
    return await openDayCost({ scanId: report.scanId, siteId: a.siteId, publishDate: a.publishDate, further: a.further }, async (cost): Promise<DayPageOutcome> => {
      const page = { siteId: a.siteId, site, report, opportunity, publishDate: a.publishDate };
      const own = sinceNow(cost);
      let outcome: DayPageOutcome;
      try {
        // A fix is a metadata-only update: one call, no regeneration loop — the only rule it can fail is the customer's
        // own do-not-claim list, which a second attempt at the same page would read the same way.
        outcome = opportunity.type === "fix_page" ? await fixPage(page, own) : await writePage({ ...page, attempts: MAX_AUTOMATIC_ATTEMPTS, startedAt, fixStep: "owe" }, own);
      } catch (error) {
        if (!(error instanceof PageStopped)) throw error;
        outcome = { ok: false, because: "customer_stop" };
      }
      // Out of credit, every topic would be refused the same: the day ends as funds and no topic rests.
      if (!outcome.ok && own.fundsRefused?.() === true) outcome = { ok: false, because: "vendor_funds" };
      if (!outcome.ok && (outcome.because === "customer_stop" || (outcome.because === "step_failed" && outcome.draftId === null))) outcome = { ...outcome, cents: own.spentCents() };
      // A test draft is one page that moves no topic: its row is ended by `writeTestDraft`.
      if (inTest()) return outcome;
      await settle(outcome, opportunity.id, site);
      // A topic its pack cannot fill rests as a stopped one does.
      if (!outcome.ok && outcome.because === "step_failed" && outcome.draftId === null && outcome.step.startsWith("pack")) await restTopic(opportunity.id, now, { zone: site.timeZone });
      return outcome;
    });
  } catch (error) {
    // Issue 886: another delivery of this tick wrote the date's row while this one was writing its page. The index
    // refused the second row, so this run wrote nothing, and the store gave back its claim: its opportunity is open.
    if (error instanceof DraftDateTaken) return { ok: false, because: "already_drafted" };
    throw error;
  }
}

/** The day's cost context as one page sees it: the same ceiling, and a spend counted from here. */
function sinceNow(cost: CostContext): CostContext {
  const before = cost.spentCents();
  return before === 0 ? cost : { ...cost, spentCents: () => cost.spentCents() - before };
}

/** The rows on these sites that no run will finish. */
export async function leftPages(siteIds: readonly string[], now: Date): Promise<readonly LeftPage[]> {
  return generateStore().leftPages(siteIds, now);
}

/** Ends one of them at 0¢. A cut-off write's day is opened again first while it is still ahead, so a failed re-open
 *  leaves the row for the next tick, and the day is written again with no one's step. */
export async function stopLeftPage(page: LeftPage, now: Date): Promise<void> {
  if (page.interrupted && page.scheduledFor !== null) {
    const site = await generateStore().siteFacts(page.siteId);
    if (page.scheduledFor >= localDay(now, siteZone(site?.timeZone))) await (await import("@/lib/publish/daily")).reopenDraftDay(page.siteId, page.scheduledFor);
  }
  await stopPage(page.draftId, page.why, now);
}

/** A row's owed fix, written in the date's one cost context. Its one fix call is the pipeline's own. `now` is the run's due hour. */
export async function writeFallback(page: PageInput, now: Date, further?: number): Promise<DayPageOutcome> {
  const outcome = await openDayCost({ scanId: page.report.scanId, siteId: page.siteId, publishDate: page.publishDate, further }, (cost) => writePage({ ...page, attempts: 1 }, cost));
  await settle(outcome, page.opportunity.id, page.site);
  return outcome;
}

interface PageInput {
  siteId: string;
  site: SiteFacts;
  report: StoredReport;
  opportunity: Opportunity;
  publishDate: string | null;
  /** The date's row, where one is already written. */
  draftId?: string;
  fixStep?: "owe" | "owed"; // `GenerateInputs.fixStep`
}

/** What a run's outcome does outside its row: a written draft queues its opportunity (SPEC §7, issue 712), and one the
 *  rules stopped twice is mailed to the owner. The row itself is ended by `stopPage`, in the caller's own step. */
async function settle(outcome: DayPageOutcome, opportunityId: string, { domain }: SiteFacts): Promise<void> {
  // A test draft moves no topic and mails no one: `writeTestDraft` ends its row.
  if (inTest()) return;
  if (outcome.ok) {
    await queueForDraft(opportunityId);
  } else if (outcome.because === "rules" && outcome.draftId !== null && outcome.attempts >= 2) {
    await alertStoppedTwice({ domain, draftId: outcome.draftId, attempts: outcome.attempts, failed: await recordedRules(outcome.draftId), stopped: outcome.stopped });
  }
}

/** The rules on the row: what stopped its last attempt. */
async function recordedRules(draftId: string): Promise<string[]> {
  const row = await generateStore().draftById(draftId);
  return (readRecordedRules(row?.rule_failures) ?? []).map((failure) => failure.rule);
}

/**
 * SPEC §7 (owner, D27, 2026-10-02): "A draft that fails twice is an alert to
 * investigate, never a normal outcome." The owner is mailed the site, the
 * rules and the sentences that broke them — what is needed to tell a bad
 * page from a bad rule. The customer is told by the draft itself (#880).
 *
 * Never a throw: the page is stopped and rested either way, and a report
 * that fails must not fail the run it reports on.
 */
async function alertStoppedTwice(a: {
  domain: string;
  draftId: string;
  attempts: number;
  failed: readonly string[];
  stopped: readonly FixNote[] | undefined;
}): Promise<void> {
  try {
    const { reportIncident } = await import("@/lib/mail/ops");
    await reportIncident({
      occasion: "draft-stopped-twice",
      domain: a.domain,
      draftId: a.draftId,
      attempts: a.attempts,
      failed: a.failed.map((rule) => ({
        rule,
        sentences: a.stopped?.find((note) => note.rule === rule)?.sentences ?? [],
      })),
    });
  } catch (error) {
    console.warn(JSON.stringify({ event: "draft_stopped_twice_alert", outcome: "threw", error: error instanceof Error ? error.name : "unknown" }));
  }
}

/**
 * SPEC §7: ends a page that will not go out, in one move. Its topic rests until the site's next weekly commit, its date is
 * given up and its row is kept, `skipped` with what stopped it. Returns that cause, as the day's record names it.
 *
 * Only a page short of review is ended here: a step delivered twice finds one already in review, or already ended, and
 * leaves it. The topic and the date go first, so a run cut off between them is finished by the next one.
 */
export async function stopPage(draftId: string, why: string, now: Date): Promise<string> {
  const store = generateStore();
  const row = await store.draftById(draftId);
  const rules = /^(?:rules:|step_failed|review:)/.test(why) ? [] : [...new Set((readRecordedRules(row?.rule_failures) ?? []).filter(stops).map((failure) => failure.rule))];
  const reason = rules.length > 0 ? `rules:${rules.join(",")}` : why;
  if (row !== null && (row.state === "generating" || row.state === "needs_attention")) {
    // A row an earlier build left stopped has had its topic's rest.
    if (row.state === "generating") await restTopic(row.opportunity_id, now, { zone: siteZone((await store.siteFacts(row.site_id))?.timeZone) });
    // The row keeps which date it was, so its spend still counts there.
    if (row.scheduled_for !== null) await store.patchDraft(draftId, { scheduled_for: null, meta: { ...(row.meta as object | null), [GAVE_UP]: row.scheduled_for } });
    const { transition } = await import("@/lib/publish/machine");
    await transition(draftId, "skipped", { kind: "system", job: "draft/generate" }, { reason });
  }
  // The day's record separates its topics by commas. A stop the clock or the budget made is named as that.
  return (why === "rules" ? reason : why).replaceAll(",", "+");
}

async function fixPage(a: PageInput, cost: CostContext): Promise<DayPageOutcome> {
  const pageUrl = a.opportunity.targetRef;
  const { readSiteProfile } = await import("@/lib/site-profile/store");
  const profile = await readSiteProfile(a.site.domain);
  const otherTitles = (profile?.inventory ?? [])
    .filter((row) => row.url !== pageUrl && row.title !== "")
    .map((row) => row.title);
  const fixed = await generatePageFix(cost, {
    siteId: a.siteId,
    opportunity: a.opportunity,
    scheduledFor: a.publishDate,
    domain: a.site.domain,
    doNotClaim: a.site.doNotClaim,
    voiceText: a.site.voiceText,
    otherTitles,
  });
  if (fixed.ok) return { ok: true, draftId: fixed.draftId };
  if (fixed.reason === "step_failed") {
    return { ok: false, because: "step_failed", draftId: fixed.draftId, step: fixed.step };
  }
  return { ok: false, because: "rules", draftId: fixed.draftId, attempts: fixed.attempt };
}

async function writePage(a: PageInput & { attempts: number; startedAt?: number }, cost: CostContext): Promise<DayPageOutcome> {
  const { site, report } = a;
  const startedAt = a.startedAt ?? Date.now();
  const opportunity = a.opportunity;

  const { ruleInputs, confirmed, locale, writingVoice, writingFor, category, linksFor, sitePages, facts, demoPhrases, livePages } = await dayInputs(a);

  /** Stages 1 and 2 for one opportunity: its type, then its context pack. */
  const packFor = async (o: Opportunity): Promise<{ pack: ContextPack; links: LinkTarget[]; pending?: true } | null> => {
    // 1. Decide (code only): which of the seven types.
    // The commit's stored type stands; a row with none takes the type its cached research fills, read at 0¢.
    const { type, own } = await dayTypes(a.siteId, o, new Date(), cost);
    if (type === null) return null;
    const as = researchedAs(type, own);
    const links = linksFor(o).filter((link) => link.url !== o.targetRef);
    const previousResearch = type === "research" ? await previousResearchOf(a.siteId) : null;
    // SPEC §7: the stored market changes on its topic, read at 0¢; an unreadable store cites only the page's own event.
    const day = a.publishDate ?? new Date().toISOString().slice(0, 10), recent = recentFacts(o, await storedChanges(a.siteId, day).catch(() => []), day);
    const packOf = (research: MarketResearch): ContextPack =>
      buildPack({
        type, ...(own === undefined ? {} : { own }),
        opportunity: o,
        site: ruleInputs,
        category,
        // Issue 1248: the market the page is written for, and whether it is
        // the site's own or the stored report's category.
        market: writingFor.market === null ? { from: "report", category } : { from: "site", ...writingFor.market },
        writingFor,
        // The founder's own line from setup's fifth question (#1133), else the
        // business's name.
        byline: confirmed.profile?.knowledge?.byline ?? ruleInputs.businessName,
        voice: site.voiceText,
        writingVoice,
        profile: confirmed.profile,
        facts,
        research: { ...research, facts: [...recent, ...research.facts] },
        report,
        sitePages,
        links,
        pageType: pageTypeOf(o),
        previousResearch,
        now: new Date(),
        locale,
        livePages: livePages.map((page) => page.markdown),
      });
    // 2. Research, for the types that read public pages (`researchFor`).
    const market = await researchFor(cost, { ...a, o, type, as, own, locale, writingFor });
    return { pack: packOf(market), links, ...(market.pending === true ? { pending: true as const } : {}) };
  };

  // #788: one row for the date across every attempt.
  let draftId = a.draftId;
  // The pack is built once for an opportunity: a write call tried again
  // (#813) is written from the pack the first one was.
  const packs = new Map<string, Awaited<ReturnType<typeof packFor>>>();
  let retry: { shorter?: true } = {};
  for (let attempt = 1; ; attempt++) {
    const key = `${opportunity.id}:${opportunity.type}`;
    if (!packs.has(key)) packs.set(key, await packFor(opportunity));
    // Research the vendor refused for credit is unmeasured, and no page is written from it.
    if (cost.fundsRefused?.() === true) return { ok: false, because: "vendor_funds" };
    const built = packs.get(key) ?? null;
    if (built === null) return { ok: false, because: "step_failed", draftId: draftId ?? null, step: "pack" };
    // A short pack whose search is still on the queue is not measured: no row and no rest, and the topic is tried again.
    if (meetsStandard({ pack: built.pack, pending: built.pending === true }).pending) return { ok: false, because: "research_pending" };
    const last: GenerateOutcome = await generateDraft(cost, {
      siteId: a.siteId,
      opportunity,
      scheduledFor: a.publishDate,
      site: ruleInputs,
      pack: built.pack,
      facts,
      links: built.links,
      demoPhrases,
      intent: intentFor({ query: opportunity.targetQuery, volume: opportunity.volume }, site.prompts ?? []),
      startedAt,
      ...(draftId === undefined ? {} : { draftId }), ...(a.fixStep === undefined ? {} : { fixStep: a.fixStep }), ...retry,
    });
    if (last.draftId !== null) draftId = last.draftId;
    if (last.ok) return { ok: true, draftId: last.draftId };
    if (cost.fundsRefused?.() === true) return { ok: false, because: "vendor_funds" };
    if ("owed" in last && last.draftId !== null) return { ok: false, because: "fix_owed", draftId: last.draftId };
    if (last.reason === "rules") {
      return { ok: false, because: "rules", draftId: draftId ?? null, attempts: last.attempt, ...(last.fix === undefined ? {} : { stopped: last.fix }), ...(last.stop === undefined ? {} : { stop: last.stop }) };
    }
    // A write call that did not answer is tried once more, its one flag asking a page cut off at its cap for a shorter one,
    // never the same input again; a refused answer is not. The ceiling and the job's clock would stop it too.
    if (last.step === "write" && last.answered !== true && attempt < a.attempts && !cost.capHit() && Date.now() - startedAt < PIPELINE.fixBeforeMs) {
      retry = last.answered === "cut_off" ? { shorter: true } : {};
      continue;
    }
    // A step that did not run before any row was written leaves nothing to
    // rest: the opportunity stays open for the next evening.
    return {
      ok: false,
      because: "step_failed",
      draftId: draftId ?? null,
      // A stop before writing names which of its two needs is missing.
      step: last.step === "pack" && last.missing !== undefined ? `pack:${last.missing.join(",")}` : last.step,
    };
  }
}

/** What the site's last research page was written from, so the next one is
 *  written only when a figure has changed (D42, 4). */
async function previousResearchOf(siteId: string): Promise<PackMeasurements | null> {
  const store = generateStore();
  const meta = await store.lastMetaOfType(siteId, "research");
  return readPack(meta)?.measurements ?? null;
}
