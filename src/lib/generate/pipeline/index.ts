// BUILD §8 · SPEC §7 — one page per opportunity, in five stages. Stage 1 (decide) and stage 2 (the
// context pack) are the caller's (`../index.ts`): this function is handed the pack and runs the
// rest.
//
//   2b. what the pack is short of is written with what it holds and logged as
//       `pack_short`;
//   3.  **write** — one call, the type's template filled from the pack only
//       (`./write.ts`), laid out in code (`./compose.ts`);
//   4.  **check** — code (`../rules`) reads the
//       writer's words before its table, sources and links are laid, after the
//       repairs it can make without writing a word (`./repair.ts`). A page that
//       still fails a harm check is stopped; a warning never stops one;
//   5.  `passed: true` and nothing else lets the page move toward review —
//       the veto window and publishing are the publishing engine's.
//
// **A failing draft is never queued and takes no day.** The row is written
// before the checks because the failure has to have somewhere to live, and it
// stays in `generating`, which is not a state anything publishes from, until
// the caller rests it (`../index.ts`).
//
// **A date has one row across every attempt.** A rewrite is handed the row the earlier attempt
// wrote and rewrites it in place. The row's recorded passage is frozen by a trigger, so a rewrite
// is grounded on that passage.
//
// **A step that failed is not a rule that failed.** A model that did not
// answer, the ceiling stopping a call, and a short pack all give
// `step_failed`: they do not populate `failed`.
//
// **The hard rules bind what ReachKit generates, never what the customer
// writes.** An edit the customer saves does not come through here.
import { MAX_AUTOMATIC_ATTEMPTS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { Tier } from "@/lib/llm/tiers";
import type { Opportunity } from "@/lib/opportunities";
import type { PageIntent } from "@/lib/opportunities/intent";
import { readRecordedFact, recordedFactValue } from "../fact";
import { bodyWords } from "../length";
import { applyLinks } from "../links/apply";
import { neverASource } from "./original";
import type { LinkTarget } from "../links/select";
import { actionUrl, urlKey } from "../links/select";
import { recordedRulesValue, recordedRunValue, recordedVerdictValue } from "../record";
import { deployedStandard, meetsStandard } from "../standard";
import { batteryCleared, type BatteryOutcome } from "../rules";
import { renumberSteps, withoutBrokenLinks } from "../rules/blocks";
import { linksOf } from "../rules/text";
import { namesBrand } from "../rules/brand";
import type { GroundedFact, HardRule, RuleFailure, SiteRuleInputs } from "../rules/types";
import { generateStore, type DraftRow } from "../store";
import { profileItemsUsed } from "../voice/profile-block";
import { layoutPage, withClosing, type LaidPage } from "./compose";
import { recordedRead, type SourcedFact } from "./grounding";
import type { AddsRecord } from "./adds";
import { offPage, type ContextPack } from "./pack";
import { batteryBasis, checkPage, storedClaim, tabledHeading } from "./battery";
import { onTopicFacts, withFitFact, withNamedSourcesLinked, withoutBusiness, withoutWriterNotes, type RepairRecord } from "./repair";
import { openedHome } from "@/lib/site-address";
import { copyIn } from "@/lib/presentation/copy/translated";
import { completeTables } from "./sources";
import { comparisonTable, withTable, withTableSums } from "./table";
import { titleOf, unclaimedSuperlatives } from "./title";
import { competitorOf, writePage, type PageParts } from "./write";

/** The stages a page can stop at without a rule failing. */
export type PipelineStep = "write";

/** The state a row this function writes is left in. The edge into
 *  `in_review` — with the veto clock it starts — is the publishing engine's. */
const GENERATING = "generating";

export type GenerateOutcome =
  | { ok: true; draftId: string; grounded: GroundedFact | null }
  | {
      ok: false;
      reason: "rules";
      draftId: string | null;
      failed: RuleFailure[];
      /** `drafts.hard_rule_attempts` after this run. */
      attempt: number;
    }
  | {
      ok: false;
      reason: "step_failed";
      draftId: string | null;
      step: PipelineStep;
      /** On `write`: the writer answered and its answer was refused, so buying it again would fail the same way; `cut_off`, it ran past its output cap and is asked again only for a shorter page. */
      answered?: true | "cut_off";
    };

/** Observability: per-step outcome, which rules failed, the attempt number.
 *  **Never** the prompt, the voice text, the draft body or a passage. */
function logRun(detail: Record<string, string | number | boolean | null | string[]>): void {
  console.log(JSON.stringify({ event: "draft_generated", ...detail }));
}

export { competitorOf };

/** The target search and every search the row absorbed — what the page is
 *  written for, as the pack and the checks read it. */
export function targetSearches(opportunity: Pick<Opportunity, "targetQuery" | "absorbedQueries">): string[] {
  return [...(opportunity.targetQuery === null ? [] : [opportunity.targetQuery]), ...opportunity.absorbedQueries];
}

export interface GenerateInputs {
  siteId: string;
  /** The opportunity the page is written for. Passed rather than looked up:
   *  the caller already holds it, and a second read could return a row the
   *  ranking has since moved. */
  opportunity: Opportunity;
  /** The site-local calendar date this page is for. `null` only for a stopped row that gave up its
   * date, which is rewritten and never inserted. */
  scheduledFor: string | null;
  site: SiteRuleInputs;
  /** Where the website opened, where the caller knows it and no stored read does. */
  home?: string;
  /** Stage 2's context pack: everything the page is written from. */
  pack: ContextPack;
  /** The customer's own passages the pack's facts were taken from, each with
   *  the text of the page it was read on — what the grounding rule verifies
   *  against and a repair links a figure to. */
  facts: readonly SourcedFact[];
  /** Counts what the written page adds (`./adds.ts`); `null` is not measured. */
  adds: (markdown: string) => Promise<AddsRecord | null>;
  /** The customer's own pages the page links to (`../links/select.ts`). */
  links: readonly LinkTarget[];
  /** The site's demo phrases and menu lines. */
  demoPhrases?: readonly string[];
  /** What the page is for, recorded on its row. */
  intent?: PageIntent | null;
  /** The row an earlier attempt wrote for this date, to rewrite. */
  draftId?: string;
  /** The writer's tier, where a caller has another ceiling than a customer's
   *  page. */
  tier?: Tier;
  /** The last write ran past its output cap: this one is asked for a shorter page, never the same input again. */ shorter?: true;
  /** Why the last draft of this page was refused. */ refused?: readonly RuleFailure[];
}

interface Finished {
  laid: LaidPage;
  /** The writer's words, as the rules read them. */
  writer: string;
  /** The page code lays out of them. */
  markdown: string;
  lay: (writer: string) => string;
  /** How many sentences about the writer's own inputs the repair dropped. */
  notes: number;
  /** The pack with the sums its table states. */
  summed: ContextPack;
  /** What the free first page's writer listed beside it. */
  first?: PageParts["first"];
}

export async function generateDraft(c: CostContext, a: GenerateInputs): Promise<GenerateOutcome> {
  const store = generateStore();
  const { pack } = a;

  // The ceiling, before anything runs.
  if (c.capHit()) {
    logRun({ siteId: a.siteId, step: "write", outcome: "cap" });
    return { ok: false, reason: "step_failed", draftId: a.draftId ?? null, step: "write" };
  }

  // §8 hard rule 1: a page stands on a passage of the customer's own, else on
  // research alone and says nothing of the business. A rewrite stands on the
  // passage its row already records — the trigger refuses any other.
  const existing = a.draftId === undefined ? null : await store.draftById(a.draftId);
  // A rewrite's calls are its row's from the first one.
  if (existing !== null) await c.forDraft?.(existing.id);
  const recorded = existing === null ? null : readRecordedFact(existing.grounded_fact);
  const pinned = recorded === null ? undefined : await recordedRead(a.siteId, recorded, a.facts);
  if (existing !== null && recorded !== null && pinned === undefined) return lostFact(a.siteId, existing);
  // On the page's subject, else the fit fact its business section carries; never off a page comparing a product it does not name.
  const ownFact = (passage?: string) => a.facts.find((each) => each.fact.passage === passage && !offPage(pack, each.fact.url));
  const grounding = pinned ?? ownFact(onTopicFacts(pack)[0]?.passage) ?? ownFact(pack.fitFact?.passage) ?? ownFact(pack.facts.find((fact) => !offPage(pack, fact.url))?.passage) ?? a.facts.find((each) => !offPage(pack, each.fact.url));

  const priorRepairs = recordedRepairs(existing?.meta);
  const baseMeta = {
    // The pack, whole: what the page was written from, read back by the draft screen's *written
    // from your business* and by an edit's checks.
    pack,
    contentType: pack.type,
    // The market the page was written for.
    ...(pack.business.market === null || pack.business.market === undefined ? {} : { market: pack.business.market }),
    ...(pack.profile === null ? {} : { profileItems: profileItemsUsed(pack.profile) }),
    // The search the page should rank for and the prompt it should be cited for, as decided with
    // its topic.
    ...(a.intent === undefined || a.intent === null ? {} : { intent: a.intent }),
    // Why the week committed the slot this page fills.
    ...(a.opportunity.planReason == null ? {} : { why: a.opportunity.planReason }),
    ...(priorRepairs.length === 0 ? {} : { repairs: priorRepairs }),
  };
  /** The date's row, written or rewritten. `attribution` is the byline the caller read (SPEC §7),
   * never what a model wrote. */
  const writeRow = async (fields: { title: string | null; body_md: string | null; meta: Record<string, unknown> }): Promise<string> => {
    const row = { ...fields, grounded_fact: grounding === undefined ? null : recordedFactValue(grounding.fact) };
    if (existing !== null) {
      await store.patchDraft(existing.id, row);
      return existing.id;
    }
    const id = await store.insertDraft({
      ...row,
      site_id: a.siteId,
      opportunity_id: a.opportunity.id,
      state: GENERATING,
      attribution: pack.business.byline,
      scheduled_for: a.scheduledFor,
    });
    // The calls that wrote it are named for its row.
    await c.forDraft?.(id);
    return id;
  };

  // 2b. A shortfall is written with what the pack holds.
  const basis = batteryBasis({ pack, opportunity: a.opportunity, site: a.site, facts: a.facts, grounding, ...(a.demoPhrases === undefined ? {} : { demoPhrases: a.demoPhrases }) });
  const { template, length, table, names, passages, withList } = basis;
  // What the page is written without, recorded as next week's ranking input.
  const packShort = pack.missing;
  const shortfall: Record<string, string[]> = packShort.length === 0 ? {} : { pack_short: [...packShort] };

  const writing = {
    template,
    pack,
    length,
    ...(a.tier === undefined ? {} : { tier: a.tier }), ...(a.shorter === true ? { shorter: true as const } : {}), ...(a.refused === undefined ? {} : { refused: a.refused }),
    ...(a.demoPhrases === undefined ? {} : { demoPhrases: a.demoPhrases }),
    ...(competitorOf(a.opportunity) === null ? {} : { competitor: competitorOf(a.opportunity)! }),
  };

  // 3. Write: one call.
  const written = await writePage(c, writing);
  if (written.kind === "unmeasured") return stepFailed(a.siteId, "write", a.draftId, written.because === "cut_off" ? "cut_off" : written.because === "list_unread");

  const tidy = {
    title: titleOf(pack),
    // Both pools: a quotation stands where it is either's exact words.
    sources: [...pack.facts.map((fact) => ({ passage: fact.passage, url: fact.url, own: true as const })), ...pack.claims.map((claim) => ({ passage: claim.passage, url: claim.url }))],
    facts: [...passages, ...pack.claims.map((claim) => claim.passage)],
    promises: pack.profile?.promises ?? [],
    language: pack.locale?.language ?? "en",
    names: [...names, ...pack.products.map((product) => product.domain.split(".")[0] ?? "")],
    unclaimed: unclaimedSuperlatives(pack),
    wholeAnswer: pack.first !== undefined,
  };
  const live = pack.pages.flatMap((page) => (page.status === "published" && page.url != null && page.title !== null ? [{ url: page.url, label: page.title }] : []));
  // A fact of the knowledge base links the page it was read from, as a passage does.
  const knowledge = pack.profile?.knowledge, readFrom = knowledge === undefined ? [] : [...knowledge.offerings, ...knowledge.differentiators, ...knowledge.proof].map((item) => item.from).filter((from) => from !== "founder" && !neverASource(from));
  const home = a.home ?? (await openedHome(a.site.domain));
  const linking = { domain: a.site.domain, targets: a.links, live, groundedUrl: grounding?.fact.url, factUrls: [...pack.facts.map((fact) => fact.url), ...readFrom, ...(pack.fitFact?.url == null ? [] : [pack.fitFact.url])], dated: { dated: basis.dated, language: pack.locale?.language ?? "en" } };

  /** The parts as the writer's words, tidied in code: the links held to the chosen pages, no table
   * cell left empty, the closing line last. `lay` then makes the page of them (SPEC §7): a
   * listicle's table is the one code built, under its at-a-glance section's opening paragraph, the
   * pages the body did not reach are listed, the closing is the link to its action, and the
   * sources list of the market pages the body cites is written here and never by the model. */
  const finish = (asWritten: PageParts): Finished => {
    // The row's fit fact stands in the business section, added in code at 0¢.
    const parts = grounding === undefined ? asWritten : withFitFact(asWritten, { pack, template, businessName: a.site.businessName });
    const shaped = layoutPage(parts, template, tidy);
    // With no passage of its own, the page names the business nowhere: not in its body, its FAQ or its closing line. The free first page is the business's own.
    const saysName = grounding !== undefined || pack.first !== undefined;
    const quiet = (text: string): boolean => saysName || !namesBrand(text, a.site);
    const glance = tabledHeading(template, shaped.sections);
    // The writer's notes about its pack or brief go before any check reads the page.
    // In the free first page's short answer one is refused, never cut out.
    const box = pack.first === undefined ? "" : `${shaped.body.bodyMarkdown.split("\n:::", 1)[0]!}\n:::`;
    const notes = withoutWriterNotes(shaped.body.bodyMarkdown.slice(box.length), shaped.faq, pack.locale?.language ?? "en", glance);
    const laid = { ...shaped, body: { ...shaped.body, bodyMarkdown: withNamedSourcesLinked(box === "" ? notes.markdown : `${box}\n\n${notes.markdown.trimStart()}`, pack.claims, pack.locale?.language ?? "en", glance) }, faq: notes.faq.filter((entry) => quiet(`${entry.question} ${entry.answer}`)), closing: quiet(shaped.closing) ? shaped.closing : "" };
    const own = laid.sections.find((section) => section.key === "business")?.heading;
    // A stray bracket goes and a numbered list counts from 1, in code, before stage 4 reads the page.
    const tidied = renumberSteps(withoutBrokenLinks(laid.body.bodyMarkdown));
    const written = completeTables(applyLinks(saysName ? tidied : withoutBusiness(tidied, a.site, pack.locale?.language ?? "en", glance).markdown, { ...linking, appendMissing: false }));
    const closing = applyLinks(laid.closing, { ...linking, appendMissing: false }).trim();
    const writer = [written.trimEnd(), closing].filter(Boolean).join("\n\n");
    const criteria = asWritten.criteria ?? [];
    const compared = table === null || criteria.length === 0 ? table : (comparisonTable(pack, template.blocks.table!.rivals, criteria) ?? table);
    const lay = (words: string): string => {
      // The closing is laid as its link only while a repair left it as written.
      const closed = closing !== "" && words.trimEnd().endsWith(closing);
      const body = closed ? words.trimEnd().slice(0, -closing.length) : words;
      const tabled = compared === null ? body : withTable(body, glance, [compared.markdown, compared.currencies, compared.checked].filter((line) => line !== null).join("\n\n"), pack.answerCounts);
      return withList(withClosing(applyLinks(tabled, { ...linking, appendUnder: own, appendLead: copyIn(pack.locale?.language ?? "en", "body.related.lead"), appendMissing: pack.first === undefined }), closed ? closing : "", actionUrl(laid.closing, a.links, a.site.domain, home)));
    };
    return { laid, writer, markdown: lay(writer), lay, notes: notes.dropped, summed: withTableSums(pack, compared), first: asWritten.first };
  };

  const metaOf = (page: Finished, repairs: readonly RepairRecord[], outcome?: BatteryOutcome): Record<string, unknown> => {
    const linked = new Set(linksOf(page.markdown).map(urlKey));
    const used = pack.facts.filter((fact) => linked.has(urlKey(fact.url)) || page.markdown.includes(fact.passage));
    return {
      ...baseMeta,
      pack: page.summed,
      ...(page.first === undefined ? {} : { first: page.first }),
      description: page.laid.body.description,
      // "Three to six questions buyers ask, stored as `drafts.meta.faq`" —
      // beside the page, never in its body.
      faq: page.laid.faq,
      // Which of the template's sections each heading fills.
      sections: page.laid.sections,
      // The business facts the page states or links, each with the page it was read from — the
      // grounded one always among them.
      factsUsed: [...(grounding === undefined ? [] : [grounding.fact]), ...used.filter((fact) => fact.passage !== grounding?.fact.passage)].map((fact) => ({
        passage: fact.passage,
        url: fact.url,
      })),
      // The market facts the page was handed. With the rival it is from or about and the plan it is
      // true of, so the weekly fact batch can read that page again.
      marketFacts: page.summed.claims.map(storedClaim),
      // The pages code chose for this page to link, each with why — what the draft screen's *Links
      // on this page* reads.
      links: a.links.map((link) => ({ url: link.url, label: link.label, source: link.source, why: link.why ?? null })),
      length: { words: bodyWords(page.markdown), floor: length.floor, ceiling: length.ceiling, ...(basis.short ? { typeFloor: basis.noRoomFor } : {}) },
      ...(repairs.length === 0 ? {} : { repairs: [...priorRepairs, ...repairs] }),
      // The rules this run asked of the page and the ones it failed first and then cleared, for the
      // draft screen's Checks list.
      ...(outcome === undefined ? {} : { checks: recordedRunValue(outcome, broken, a.site.young), standard: (({ parts, met }) => ({ parts, met, version: deployedStandard(), ...(packShort.length === 0 ? {} : { packShort }) }))(standardOf(page, outcome)) }),
    };
  };

  const standardOf = (page: Finished, outcome: BatteryOutcome) => meetsStandard({ failed: outcome.failed, markdown: page.markdown, sections: page.laid.sections.length, basis, notes: page.notes });

  /** Every rule a check of this run failed, before any repair. */
  const broken = new Set<HardRule>();
  const page = finish(written.value);
  const draftId = await writeRow({ title: page.laid.body.title, body_md: page.markdown, meta: metaOf(page, []) });

  // 4. Check: code only.
  const check = async (candidate: Finished) => {
    const { laid } = candidate;
    const page = { title: laid.body.title, heading: laid.body.heading, description: laid.body.description, sections: laid.sections, faq: laid.faq };
    const checked = await checkPage(c, basis, page, candidate.writer, { siteId: a.siteId, draftId, broken, lay: candidate.lay });
    return { ...checked, page: { ...candidate, laid: { ...laid, body: { ...laid.body, description: checked.description } }, writer: checked.writer, markdown: checked.markdown } };
  };

  const record = async (checked: Awaited<ReturnType<typeof check>>, repairs: readonly RepairRecord[], attempts: number | null): Promise<AddsRecord | null> => {
    const adds = await a.adds(checked.page.writer);
    await store.patchDraft(draftId, {
      title: checked.page.laid.body.title,
      body_md: checked.page.markdown,
      meta: { ...metaOf(checked.page, repairs, checked.outcome), adds },
      claim_check: recordedVerdictValue(checked.outcome.claim),
      // Written on every run — the empty array on a run that found nothing, because "the checks ran
      // and passed" and "no check has touched this row" are different facts.
      rule_failures: recordedRulesValue(checked.outcome),
      // The publishing engine's guard on `generating → in_review`, written
      // here and nowhere else. An unrun fit check leaves it false: "we could
      // not check" is not "it passed".
      hard_rules_passed: batteryCleared(checked.outcome),
      ...(attempts === null ? {} : { hard_rule_attempts: Math.min(attempts, MAX_AUTOMATIC_ATTEMPTS) }),
    });
    return adds;
  };

  const attemptsBefore = existing?.hard_rule_attempts ?? 0;
  const checked = await check(page), { repairs } = checked;

  const attempt = attemptsBefore + 1;
  const adds = await record(checked, repairs, checked.outcome.passed ? null : attempt);

  if (checked.outcome.passed) {
    const short = standardOf(checked.page, checked.outcome).parts.filter((part) => part.state === "short").map((part) => `${part.part}:${part.have}/${part.need}`);
    logRun({ siteId: a.siteId, draftId, outcome: "passed", type: pack.type, short, adds: adds?.specifics.length ?? null, ...shortfall, costCents: Math.round(c.spentCents()) });
    return { ok: true, draftId, grounded: grounding?.fact ?? null };
  }

  // A page that still fails is stopped: never queued, no day taken.
  logRun({ siteId: a.siteId, draftId, outcome: "rules", attempt, type: pack.type, ...shortfall });
  return {
    ok: false,
    reason: "rules",
    draftId,
    failed: checked.outcome.failed,
    attempt,
  };
}

/** The repairs an earlier attempt recorded on this row. */
function recordedRepairs(meta: unknown): RepairRecord[] {
  const value = (meta as { repairs?: unknown } | null)?.repairs;
  return Array.isArray(value) ? (value as RepairRecord[]) : [];
}

/** Hard rule 1 on a rewrite: the passage the row records is no longer on its page, and the trigger will not let the row
 *  stand on another. Recorded on that row and counted like any other, so the caller stops it with why. */
async function lostFact(siteId: string, row: DraftRow): Promise<Extract<GenerateOutcome, { reason: "rules" }>> {
  const failed: RuleFailure[] = [{ rule: "grounding" }];
  const attempt = row.hard_rule_attempts + 1;
  await generateStore().patchDraft(row.id, { rule_failures: failed, hard_rule_attempts: Math.min(attempt, MAX_AUTOMATIC_ATTEMPTS), hard_rules_passed: false });
  logRun({ siteId, draftId: row.id, outcome: "rules", failed: "grounding", attempt });
  return { ok: false, reason: "rules", draftId: row.id, failed, attempt };
}

/** A step that did not run. On a rewrite the date's row already exists, and the failure names it so
 * the caller can rest it. */
function stepFailed(siteId: string, step: PipelineStep, draftId: string | undefined, answered: boolean | "cut_off" = false): GenerateOutcome {
  logRun({ siteId, step, outcome: "step_failed" });
  return { ok: false, reason: "step_failed", draftId: draftId ?? null, step, ...(answered === false ? {} : { answered }) };
}
