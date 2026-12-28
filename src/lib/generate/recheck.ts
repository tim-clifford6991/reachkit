// A stored page's words through the same battery a page as written goes through
// (`./pipeline/battery.ts`), at 0¢ with every model call refused: the fit check's stored verdict
// stands for the sentences today's reading still asks about. First code mends what it can from the
// row's own words: the planned title stands, held where it carries the business's promise figure
// (OR4); the description is fitted; a do-not-claim sentence the rules fail is dropped, and so is a
// sentence the stored fit verdict named. A title's want of a specific alone never fails it.
import type { CostContext } from "@/lib/costs";
import type { Opportunity } from "@/lib/opportunities";
import { stillAsked, type FitVerdict } from "./claims/fit";
import { readRecordedFact } from "./fact";
import { batteryBasis, checkPage, siteRulesOf, type BatteryBasis, type CheckedPage } from "./pipeline/battery";
import { fitDescription } from "./pipeline/compose";
import { allowedFacts, readAllFacts, readDemoPhrases, recordedRead, type SourcedFact } from "./pipeline/grounding";
import { readPack, type ContextPack } from "./pipeline/pack";
import { withoutClaimed, withoutUnfit, withoutWriterNotes } from "./pipeline/repair";
import { languagePack } from "@/lib/locale/language";
import { promiseFigures, titleRuleFor } from "./pipeline/title";
import { readRecordedRules, readRecordedRun, recordedRulesValue, recordedRunValue, recordedVerdictValue, stops } from "./record";
import { batteryCleared } from "./rules";
import { answerBoxOf } from "./rules/blocks";
import type { HardRule, RuleFailure, SiteRuleInputs } from "./rules/types";
import type { StoredReport } from "@/lib/scan/report";
import type { DraftPatch, DraftRow, SiteFacts } from "./store";
import { confirmedForWriting } from "./voice/confirmed";
import type { PromptProfile } from "./voice/profile-block";

/** Every model call refused, so the re-check buys nothing. */
const REFUSED: CostContext = {
  cap: "DRAFT",
  recordFetch: async () => ({ skipped: "cap" }),
  capHit: () => true,
  spentCents: () => 0,
  degraded: () => false,
};

export interface RecheckWorld {
  site: SiteRuleInputs;
  facts: readonly SourcedFact[];
  demoPhrases?: readonly string[];
  /** The business's confirmed profile as it stands, for a version that is read against today's facts. */
  profile?: PromptProfile | null;
  opportunity: Opportunity;
  now: Date;
}

export type RecheckOutcome =
  | { kind: "skipped"; reason: "no_page" }
  | { kind: "held"; reason: "title_promise_figure"; figures: string[] }
  | { kind: "checked"; passed: boolean; failed: RuleFailure[]; cleared: HardRule[]; fit: FitVerdict["state"]; spentCents: number; patch: DraftPatch };

/** What the re-check mended, as the row records it (`drafts.meta.recheck`). */
export interface RecheckFixes {
  descriptionBefore?: string;
  description?: string;
  sentenceDropped?: string[];
}

type Meta = Record<string, unknown>;
const metaOf = (row: DraftRow): Meta => (typeof row.meta === "object" && row.meta !== null ? (row.meta as Meta) : {});

/** What the checks read of a stored row that its words do not change. */
export async function storedBasis(row: DraftRow, pack: ContextPack, world: Omit<RecheckWorld, "now">, ownWords?: true): Promise<BatteryBasis> {
  const recorded = readRecordedFact(row.grounded_fact);
  const grounding = recorded === null ? undefined : ((await recordedRead(row.site_id, recorded, world.facts)) ?? { fact: { passage: recorded.passage, url: recorded.url, readAt: recorded.readAt ?? new Date(0) }, sourceText: "" });
  const { opportunity, site, facts, demoPhrases } = world;
  // A page written before its claims were judged is not asked at 0¢ what no call can answer.
  const run = readRecordedRun(row.meta), judged = pack.type === "listicle" || run?.asked.includes("fit_claim") === true || run?.notRun?.includes("fit_claim") === true;
  return batteryBasis({ pack, opportunity, site, facts, ...(judged ? {} : { unjudged: true as const }), ...(grounding === undefined ? {} : { grounding }), ...(demoPhrases === undefined ? {} : { demoPhrases }), ...(ownWords === undefined ? {} : { ownWords }) });
}

/** A stored page's words as `body` under today's whole battery, every model call refused: what code mends of them,
 *  what still fails, and what to record; a promise figure the live title `was` already carried holds nothing. A row with no body, pack or grounded fact was never a page to check. */
export async function checkStoredAt0(row: DraftRow, body: string, world: RecheckWorld, was?: string): Promise<RecheckOutcome> {
  const pack = readPack(row.meta);
  const recorded = readRecordedFact(row.grounded_fact);
  if (body === "" || pack === null || recorded === null) return { kind: "skipped", reason: "no_page" };
  const meta = metaOf(row);
  const basis = await storedBasis(row, pack, world);
  const stopped = readRecordedRules(row.rule_failures) ?? [];
  const { page, markdown, fixes } = mend(row, body, pack, basis, stopped);
  const { title } = page;
  const carried = was === undefined ? [] : promiseFigures(was, pack), figures = promiseFigures(title, pack).filter((figure) => !carried.includes(figure));
  if (figures.length > 0) return { kind: "held", reason: "title_promise_figure", figures };
  const fit = storedFit(row, stopped, { title, markdown, site: world.site, titleOwed: (titleRuleFor(pack, page).business?.length ?? 0) > 0 });
  const broken = new Set<HardRule>();
  const at = { siteId: row.site_id, draftId: row.id, broken, ...(fit === undefined ? {} : { fit }) };
  const settled = row.hard_rule_attempts >= 2;
  const checked = await checkPage(REFUSED, basis, page, markdown, at, settled);

  const failed = recordedRulesValue(checked.outcome);
  const passed = batteryCleared(checked.outcome);
  const priorRepairs = Array.isArray(meta.repairs) ? meta.repairs : [];
  return {
    kind: "checked",
    passed,
    failed,
    cleared: [...new Set(stopped.map((failure) => failure.rule))].filter((rule) => !failed.some((failure) => failure.rule === rule)),
    fit: checked.outcome.fit.state,
    spentCents: REFUSED.spentCents(),
    patch: {
      body_md: checked.markdown,
      meta: {
        ...meta,
        description: page.description,
        faq: page.faq,
        ...(Object.keys(fixes).length === 0 ? {} : { recheck: { ...(meta.recheck as RecheckFixes | undefined), ...fixes } }),
        checks: recordedRunValue(checked.outcome, broken, world.site.young),
        ...(checked.repairs.length === 0 ? {} : { repairs: [...priorRepairs, ...checked.repairs] }),
      },
      claim_check: recordedVerdictValue(checked.outcome.claim),
      rule_failures: failed,
      hard_rules_passed: passed,
    },
  };
}

/** The stored page with what code mends from its own words, no word added: its planned title, the description fitted
 *  (the short answer's where none was written), and the writer's notes and the do-not-claim sentences the rules fail
 *  dropped. */
function mend(row: DraftRow, written: string, pack: ContextPack, basis: BatteryBasis, stopped: readonly RuleFailure[]): { page: CheckedPage; markdown: string; fixes: RecheckFixes } {
  const meta = metaOf(row);
  const noted = withoutWriterNotes(written, Array.isArray(meta.faq) ? meta.faq : [], languagePack(pack.locale?.language ?? "en").writerNotes);
  const body = noted.markdown;
  const title = row.title ?? "";
  const sections = Array.isArray(meta.sections) ? meta.sections : [];
  const before = typeof meta.description === "string" ? meta.description : "";
  const answer = answerBoxOf(body) ?? "";
  const description = fitDescription(before.trim() === "" ? answer : before, answer);
  const page: CheckedPage = { title, heading: typeof meta.heading === "string" ? meta.heading : title, description, sections, faq: noted.faq };
  const claimed = withoutClaimed(body, basis.site.doNotClaim);
  // The sentences the stored fit verdict named go as the write's repair drops them; only those
  // today's reading still asks about (a link's label is not one).
  const named = stillAsked(
    { state: "failed", sentences: storedFitSentences(stopped) },
    { title, markdown: claimed.markdown, businessName: basis.site.businessName, domain: basis.site.domain, titleOwed: (titleRuleFor(pack, page).business?.length ?? 0) > 0 }
  );
  const unfit = withoutUnfit(claimed.markdown, named.state === "failed" ? named.sentences : []);
  const dropped = [...claimed.dropped, ...unfit.dropped];
  return {
    page,
    markdown: unfit.markdown,
    fixes: {
      ...(description === before ? {} : { descriptionBefore: before, description }),
      ...(dropped.length === 0 ? {} : { sentenceDropped: dropped }),
    },
  };
}

/** The sentences the fit check named when the page was stopped. */
function storedFitSentences(stopped: readonly RuleFailure[]): string[] {
  const failure = stopped.find((each) => each.rule === "fit_claim");
  return failure?.detail?.rule === "fit_claim" ? failure.detail.sentences : [];
}

/** The stops a checked page fails, never a warning; with none, the check that could not run at 0¢, as the record names it. */
export function stoppedBy(outcome: Extract<RecheckOutcome, { kind: "checked" }>): string[] {
  const rules = outcome.passed ? [] : [...new Set(outcome.failed.filter((failure) => stops(failure)).map((failure) => failure.rule))];
  return rules.length > 0 || outcome.passed ? rules : [outcome.fit !== "passed" ? "fit_claim" : "do_not_claim"];
}

/** `body` as a new version of a live row under its own title, judged at 0¢, with the stops it fails that the live words do not. */
export async function versionAt0(live: DraftRow, before: string, body: string, world: RecheckWorld): Promise<{ checked: Extract<RecheckOutcome, { kind: "checked" }>; added: string[] } | { reason: string }> {
  const row = { ...live, rule_failures: null, hard_rule_attempts: 0 }, checked = await checkStoredAt0(row, body, world, live.title ?? "");
  if (checked.kind !== "checked") return { reason: checked.reason };
  const stops = stoppedBy(checked), was = stops.length === 0 ? null : await checkStoredAt0(row, before, world, live.title ?? "");
  return { checked, added: stops.filter((rule) => was?.kind !== "checked" || !stoppedBy(was).includes(rule)) };
}

/** The fit check's stored verdict, a check that never ran included, kept only for the sentences today's reading still
 *  asks about. `undefined` where no fit check was recorded, which a refused call then leaves unrun. */
function storedFit(row: DraftRow, stopped: readonly RuleFailure[], page: { title: string; markdown: string; site: SiteRuleInputs; titleOwed: boolean }): FitVerdict | undefined {
  const failure = stopped.find((each) => each.rule === "fit_claim");
  const run = readRecordedRun(row.meta);
  const notRun = run?.notRun?.includes("fit_claim") === true ? { notRun: true as const } : {};
  if (failure?.detail?.rule !== "fit_claim") return notRun.notRun === true || run?.asked.includes("fit_claim") === true ? { state: "passed", ...notRun } : undefined;
  return stillAsked({ state: "failed", sentences: failure.detail.sentences, ...notRun }, { title: page.title, markdown: page.markdown, businessName: page.site.businessName, domain: page.site.domain, titleOwed: page.titleOwed });
}

/** The site's own sets as the battery reads them: its rules, the facts it allows, and the demo text it must not repeat. */
export async function siteSets(siteId: string, site: SiteFacts, report: StoredReport): Promise<Pick<RecheckWorld, "site" | "facts" | "demoPhrases" | "profile">> {
  const confirmed = await confirmedForWriting({ siteId, domain: site.domain });
  const facts = allowedFacts(await readAllFacts({ siteId }), confirmed.factsOff);
  const demoPhrases = [...(await readDemoPhrases({ siteId }).catch(() => [])), ...confirmed.factsOff];
  return { site: siteRulesOf(site, report, await (await import("./day-refresh")).newSite(siteId, new Date())), facts, demoPhrases, profile: confirmed.profile };
}
