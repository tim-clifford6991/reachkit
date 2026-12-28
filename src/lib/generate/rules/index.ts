// BUILD §8 · SPEC §7 — the stage-4 checks.
//
// §8's rules are "enforced in code, not prompts", and this is the one place they are all run, every
// one a deterministic pass over finished text that costs nothing. The never-claim list is matched
// by its own words. One rule is a model's: the fit check, SPEC §0's one judgement of "unsupported",
// on a list page only (about 1¢).
//
// **Every rule runs, and the failure list carries all of them** — not the
// first. The one fix call is told every check the page failed.
//
// **An unrun fit check fails every business sentence.** "We could not check"
// is never a pass, and never a stop of its own: the fit drop removes them.
//
// The order is `HARD_RULES`' order, so a failure list is comparable across
// runs.
import type { CostContext } from "@/lib/costs";
import { claimCheck } from "../claims/check";
import type { ClaimVerdict } from "../claims/check";
import {
  checkFirstBlockAnswers,
  checkTraceableNumerals,
  poolPassages,
  type BriefRuleInputs,
} from "./brief";
import { checkRequiredBlocks, type BlockRuleInputs } from "./blocks";
import { checkCitesMarket, type CitesRuleInputs } from "./cites";
import { checkDemoText } from "./demo";
import { brandSentences, fitCheck, type FitVerdict } from "../claims/fit";
import type { PromptProfile } from "../voice/profile-block";
import { checkDistinctHeadings } from "./headings";
import { checkHonestRow } from "./honest";
import { checkGrounding } from "./grounding";
import { checkHiddenText, checkMachineAddress } from "./hidden";
import { checkUnsourcedTestimonial } from "./people";
import { checkProse, proseText, type ProseRuleInputs } from "./prose";
import { checkRivalSource } from "./rivals";
import { pageText, renderOf, withoutLaid, withoutReferenceLists, type PageWords } from "./text";
import { checkStandaloneLead } from "./standalone";
import { checkTitle, titleFigures, type TitleRuleInputs } from "./title";
import { stops } from "../record";
import { HARD_RULES, SWITCHED_RULES } from "./types";
import type { GroundedFact, HardRule, ModelRule, RuleFailure, SiteRuleInputs } from "./types";
import type { PageType } from "@/lib/opportunities/types";

/** `fit` is the fit verdict the page is held to, carried beside the claim
 *  check's: an unrun check is read as failed on every business sentence, and keeps `notRun`.
 *  `failed` holds the warnings too; `passed` reads only the failures that
 *  stop the page. */
export interface BatteryOutcome {
  passed: boolean;
  asked: HardRule[];
  failed: RuleFailure[];
  claim: ClaimVerdict;
  fit: FitVerdict;
}

/**
 * The rules this run asked of the page, in `HARD_RULES` order.
 *
 * A switched rule left off returns no failure, and that is not a pass: the
 * draft screen draws a pass only for a rule named here. Each condition is
 * the input its own check asks nothing without.
 */
export function rulesAsked(a: RuleSwitches, fitAsked: boolean): HardRule[] {
  const on: Record<string, boolean> = {
    required_blocks: a.blocks != null,
    distinct_headings: a.distinctHeadings === true,
    fit_claim: fitAsked,
    do_not_claim: a.site.doNotClaim.length > 0 || (a.demoPhrases ?? []).length > 0,
    title: a.titleRule != null,
    plain_prose: a.prose != null,
    cites_market: a.cites != null,
    standalone_lead: a.prose != null,
  };
  return HARD_RULES.filter((rule) => !SWITCHED_RULES.includes(rule) || on[rule] === true);
}

/** Whether the battery both ran in full and found nothing: the one answer
 *  that lets a page move toward review. */
export function batteryCleared(outcome: BatteryOutcome): boolean {
  return outcome.passed && outcome.claim.state === "passed" && outcome.fit.state === "passed";
}

/** Observability: which rules failed and the duplicated ref. **Never** the
 *  draft body, the grounded passage, or a list entry. */
function logBattery(a: { failed: readonly RuleFailure[]; claimState: string; fitState: string }): void {
  console.log(
    JSON.stringify({
      event: "hard_rules_ran",
      failed: a.failed.map((failure) => failure.rule),
      claim: a.claimState,
      fit: a.fitState,
    })
  );
}

/** What `rulesAsked` reads: whether each switch's input is handed over, so the writer is told the
 * same rules (`./brief-lines.ts`). */
export type RuleSwitches = Pick<DeterministicInputs, "pageType" | "demoPhrases" | "distinctHeadings"> & {
  site: { doNotClaim: readonly string[] };
  blocks?: unknown;
  titleRule?: unknown;
  prose?: unknown;
  cites?: unknown;
};

/** Everything the deterministic rules read. */
export interface DeterministicInputs extends PageWords {
  /** The writer's words, before code lays out its table, sources, closing and links: what every rule reads but the
   *  page-level ones. */
  markdown: string;
  /** The page as code laid it out, where it differs: what the page-level rules read (unsafe markup, a near duplicate,
   *  its blocks). Absent, they read `markdown`. */
  laid?: string;
  /** The title as written. The fit check reads it: a title is the first
   *  place a page says what the business is. */
  title: string;
  /** The page's type (SPEC §7): a market comparison's table is held to the business's own row, and
   * its words to no self-ranked "#1". `null` where the page has none — an Improve page, or a
   * caller that holds no row — and then neither is read. */
  pageType: PageType | null;
  site: SiteRuleInputs;
  grounded: GroundedFact | null;
  /** The rendered text of the customer's own page the grounded fact was
   *  drawn from, as the measurement read it on that fact's read date. The
   *  grounding rule has no other source and no fallback. */
  sourceText: string;
  /** What the brief handed the model — rules 8–12 read nothing else. */
  brief: BriefRuleInputs;
  /** The customer's own pages the business facts were read from: with the market facts' pages, what
   * a rival's figure may be sourced to. */
  factPages?: readonly string[];
  /** The site's demo phrases and menu lines. Absent, the demo-text check asks nothing. */
  demoPhrases?: readonly string[];
  /** What the page's structure is held to. Passed only for a page this product generated; absent,
   * `required_blocks` asks nothing. */
  blocks?: BlockRuleInputs;
  /** Whether the page's H2s must differ. Passed only for a Q&A this product generated; absent,
   * `distinct_headings` asks nothing. */
  distinctHeadings?: boolean;
  /** What the `<title>` is held to. Passed only for a page this product generated; absent, `title`
   * asks nothing. */
  titleRule?: TitleRuleInputs;
  /** What the page's wording is held to. Passed only for a page this product generated; absent,
   * `plain_prose` asks nothing — a founder's own words are theirs. */
  prose?: ProseRuleInputs;
  /** What the page must cite. Passed only for a generated page whose type is built from outside
   * facts; absent, `cites_market` asks nothing. */
  cites?: CitesRuleInputs;
}

/**
 * The deterministic arms, keyed by the rule they answer for. No
 * model and no I/O, so the same call re-measures a stored draft.
 *
 * **Total, not partial**. A rule with no arm here would be read as one that failed nothing — by the
 * battery's loop, which is how `passed` is decided, and by the record the draft view's Checks list
 * is drawn from. Spelling them as a total record makes an undecided rule a compile error rather
 * than a pass the product hands out for free.
 */
export function runDeterministicRules(
  given: DeterministicInputs
): Record<Exclude<HardRule, ModelRule>, RuleFailure | null> {
  const a = withoutSources(given);
  // The H1 is a heading of the page: read as its first one.
  const headed = a.heading === undefined || a.heading === a.title ? a.markdown : `# ${a.heading}\n\n${a.markdown}`;
  const drawn = drawnText(a);
  const honest = { markdown: headed, businessName: a.site.businessName, domain: a.site.domain, pageType: a.pageType };
  return {
    // Words shown as a source's are that source's word for word: the grounded passage, then a quoted testimonial.
    grounding:
      checkGrounding({ grounded: a.grounded, sourceText: a.sourceText }) ??
      checkUnsourcedTestimonial({
        markdown: a.markdown,
        ...(a.brief.marketFacts === undefined ? {} : { quotable: poolPassages(a.brief) }),
      }),
    rival_claim: checkRivalSource({
      markdown: a.markdown,
      rivals: a.site.rivals,
      ...(a.brief.marketFacts === undefined
        ? {}
        : { factPages: [...(a.factPages ?? []), ...a.brief.marketFacts.map((fact) => fact.url)] }),
    }),
    unsafe_markup: checkHiddenText({ markdown: drawn }) ?? checkMachineAddress({ rendered: renderOf(drawn) }),
    traceable_numerals: checkTraceableNumerals({ markdown: pageText(a), brief: a.brief }) ?? titleFigure(a),
    first_block_answers: checkFirstBlockAnswers({ markdown: a.markdown }),
    required_blocks:
      checkRequiredBlocks({ markdown: a.laid ?? a.markdown, title: a.title, blocks: a.blocks ?? null }) ??
      (a.blocks == null ? null : checkHonestRow({ ...honest, rivals: a.site.rivals })),
    distinct_headings: checkDistinctHeadings({ markdown: a.markdown, apply: a.distinctHeadings === true }),
    title: checkTitle({ title: a.title, ...(a.heading === undefined ? {} : { heading: a.heading }), rule: a.titleRule ?? null }),
    plain_prose: checkProse({ markdown: a.markdown, prose: a.prose ?? null }),
    cites_market: checkCitesMarket({ markdown: a.markdown, cites: a.cites ?? null }),
    standalone_lead: checkStandaloneLead({ markdown: a.markdown, language: a.prose?.language ?? null }),
  };
}

/** A figure the title or its description states that no source holds. */
function titleFigure(a: DeterministicInputs): RuleFailure | null {
  const figure = a.titleRule == null ? undefined : titleFigures(a.title, a.titleRule, a.markdown)[0]?.figure;
  return figure === undefined ? null : { rule: "traceable_numerals", detail: { rule: "traceable_numerals", figure } };
}

/** The page as published, with what code laid out: its figures are sourced by construction, so numerals read the writer's words. */
function drawnText(a: DeterministicInputs): string {
  return pageText({ ...a, markdown: a.laid ?? a.markdown });
}

/** The sources list and the site's own counts are code's, not the page's own words: the rules read the page without them. */
function withoutSources(given: DeterministicInputs): DeterministicInputs {
  const markdown = withoutLaid(withoutReferenceLists(given.markdown), given.brief.answerCounts);
  const laid = given.laid === undefined ? undefined : withoutReferenceLists(given.laid);
  if (markdown === given.markdown && laid === given.laid) return given;
  return { ...given, markdown, ...(laid === undefined ? {} : { laid }) };
}

export async function runHardRules(
  c: CostContext,
  given: DeterministicInputs & {
    /** The knowledge base the fit check judges against, where the page has
     *  one; a founder's own edit skips the check — what a founder writes of
     *  their business is the founder's word. */
    knowledge?: PromptProfile;
    /** The fit verdict an earlier read of this page reached, where the text
     *  has only been repaired in code since: the one model check is not
     *  bought twice for one page as written. */
    fit?: FitVerdict;
    /** The site's market in force, which the fit check reads beside the
     *  knowledge base. */
    market?: unknown;
    /** A list page, which an invented claim stops and an unanswered check costs its business sentences. */
    holds?: boolean;
    /** The question the free first page answers: the fit check judges every claim against it, the description's too. */
    question?: string;
  }
): Promise<BatteryOutcome> {
  const read = withoutSources(given);
  // An English page is also read by `slopless`. Loaded here and nowhere at import, so no browser
  // bundle carries a linter.
  const prose =
    read.prose === undefined || read.prose.language !== "en" || read.prose.flagged !== undefined
      ? read.prose
      : { ...read.prose, flagged: await (await import("./prose-lint")).lintProse(proseText(read.markdown, read.prose.passages)) };
  const a = { ...read, ...(prose === undefined ? {} : { prose }), knowledge: given.knowledge };
  // Assembled in `HARD_RULES` order below rather than in whatever order the
  // calls happen to be written in.
  const deterministic = runDeterministicRules(a);

  // The last two, each owning its own judgement; this file holds no second
  // implementation of either.
  const asking = {
    title: a.title,
    markdown: a.markdown,
    businessName: a.site.businessName,
    domain: a.site.domain,
    titleOwed: (a.titleRule?.business?.length ?? 0) > 0,
    ...(a.prose === undefined ? {} : { language: a.prose.language }),
    ...(a.brief.marketFacts === undefined ? {} : { claims: a.brief.marketFacts }),
    faq: a.faq,
    ...(given.question === undefined ? { meta: a.description } : { description: a.description }),
  };
  const verdict = given.fit ?? await fitCheck(c, { ...asking, facts: a.brief.facts, knowledge: a.knowledge, market: given.market, ...(given.holds === true ? { holds: true } : {}), ...(given.question === undefined ? {} : { question: given.question }) });
  // A business sentence of a list or first page the check could not read is never kept as if it had passed; a page about the business would lose every line.
  const unread = verdict.state === "unrun" && (given.holds === true || given.question !== undefined) ? brandSentences(asking) : [];
  const fit: FitVerdict = verdict.state !== "unrun" ? verdict : unread.length === 0 ? { state: "passed", notRun: true } : { state: "failed", sentences: unread, notRun: true };
  const drawn = drawnText(a);
  // A literal match of the list's own words, anywhere on the page.
  const claim = claimCheck({ text: drawn, list: a.site.doNotClaim });
  // The site's demo text and the facts the customer switched off are the same no, by whole sentence.
  const demo = checkDemoText({ markdown: drawn, phrases: a.demoPhrases });

  const failed: RuleFailure[] = [];
  for (const rule of HARD_RULES) {
    if (rule === "do_not_claim") {
      if (claim.state === "failed") failed.push({ rule: "do_not_claim", detail: { rule: "do_not_claim", matchedEntry: claim.matchedEntry } });
      else if (demo !== null) failed.push(demo);
      continue;
    }
    if (rule === "fit_claim") {
      if (fit.state === "failed") {
        failed.push({ rule: "fit_claim", detail: { rule: "fit_claim", sentences: fit.sentences } });
      }
      continue;
    }
    const failure = deterministic[rule];
    if (failure != null) failed.push(failure);
  }

  const notRun = fit.notRun === true;
  logBattery({ failed, claimState: claim.state, fitState: notRun ? "unrun" : fit.state });
  const asked = rulesAsked(a, a.knowledge !== undefined && !notRun);
  return { passed: !failed.some((failure) => stops(failure)), asked, failed, claim, fit };
}
