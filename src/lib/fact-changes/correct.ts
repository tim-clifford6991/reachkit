// One live page corrected for the facts its business changed: a new version at its address, never an edit of the live
// row (ADR-080), with each mention swapped in code at 0¢, only what code cannot fix sent to one small call capped at
// `PAGE_CALL_C`, and no sentence, row, answer or question removed. The version keeps its live version's `datedAs`, so no planner clock restarts, and enters
// review on today's battery like any other version.
import { z } from "zod";
import { CAPS } from "@/lib/config/constants";
import { withCostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { checkStoredAt0, stoppedBy, type RecheckWorld } from "@/lib/generate/recheck";
import { renderOf, sentencesOf } from "@/lib/generate/rules/text";
import { generateStore, type DraftRow } from "@/lib/generate/store";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import type { FactChange } from "./detect";
import type { LiveWords, Mention } from "./match";

/** The most one page's correction call may spend, in cents, inside the site's day (owner, 2026-12-04). */
export const PAGE_CALL_C = 2;

const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const wordsOf = (markdown: string): string => renderOf(markdown).replace(/\s+/g, " ").trim();
const unitsOf = (markdown: string): Set<string> => {
  const lines = markdown.split("\n");
  return new Set([...sentencesOf(lines.map((line) => (TABLE_ROW.test(line) ? "" : line)).join("\n")).map((sentence) => sentence.text), ...lines.filter((line) => TABLE_ROW.test(line)).map(wordsOf)]);
};
const swapAll = (text: string, from: string, to: string): string => text.split(from).join(to);

/** The live words with each mention fixed: swapped or rewritten; what neither fixed is left as it stands. */
export function corrected(words: LiveWords, mentions: readonly Mention[], rewritten: ReadonlyMap<string, string>): { words: LiveWords; left: Mention[] } {
  let { title, heading, description, body } = words;
  let faq = words.faq.map((pair) => ({ ...pair }));
  const left: Mention[] = [];
  for (const mention of mentions) {
    const to = typeof mention.fix === "object" ? mention.fix.swap : rewritten.get(mention.text);
    if (to === undefined) left.push(mention);
    else if (mention.place === "title") title = to;
    else if (mention.place === "heading") heading = to;
    else if (mention.place === "description") description = to;
    else if (mention.place === "question" || mention.place === "answer") faq = faq.map((pair) => ({ question: swapAll(pair.question, mention.text, to), answer: swapAll(pair.answer, mention.text, to) }));
    else if (mention.place === "cell") body = body.split("\n").map((line) => (TABLE_ROW.test(line) ? swapAll(line, mention.text, to) : line)).join("\n");
    else body = swapAll(body, mention.text, to);
  }
  return { words: { title, heading, description, faq, body }, left };
}

/** A recorded source that states an old figure, read again as the new sentence and the page it was read on. */
function resourced<T>(value: T, changes: readonly FactChange[], language: Language): T {
  const passage = (value as { passage?: unknown } | null)?.passage;
  if (typeof passage !== "string") return value;
  const change = changes.find((each) => figuresIn(passage, language, true).some((figure) => figure.kind === each.kind && figure.key === each.unit && figure.values.some((v) => each.old.includes(v))));
  return change === undefined ? value : { ...value, passage: change.now, url: change.url, readAt: change.readAt };
}

/** The places no swap fixed, rewritten to the new sentences by one `nano` call inside the page's `PAGE_CALL_C`; a
 *  rewrite stating a figure of the changed kind that no new sentence states is not used. */
export async function rewritten(a: { scanId: string; draftId: string; priorCents: number; spans: readonly string[]; changes: readonly FactChange[]; language: Language; locale: Locale }): Promise<{ texts: Map<string, string>; cents: number }> {
  if (a.spans.length === 0 || a.priorCents >= PAGE_CALL_C) return { texts: new Map(), cents: 0 };
  const allowed = new Set(a.changes.flatMap((change) => figuresIn(change.now, a.language, true).flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`))));
  const changed = new Set(a.changes.map((change) => `${change.kind}|${change.unit}`));
  const fits = (text: string): boolean => text.trim() !== "" && figuresIn(text, a.language, true).every((figure) => !changed.has(`${figure.kind}|${figure.key}`) || figure.values.some((value) => allowed.has(`${figure.kind}|${figure.key}|${value}`)));
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", draftId: a.draftId, priorCents: a.priorCents, holdBackCents: CAPS.DRAFT_C - PAGE_CALL_C }, async (cost) => {
    const { llm } = await import("@/lib/llm");
    const written = await llm(cost, {
      site: "generate.fact_correct",
      tier: "nano",
      schema: z.strictObject({ spans: z.array(z.strictObject({ id: z.number().int(), text: z.string() })) }),
      instructions: ["task"],
      locale: a.locale,
      input: {
        task: "Each span is from a live page of this business and states a figure the business has since changed on its own site. Rewrite each span so it states what `now` says instead: change only the figures and the words that qualify them, keep every other word, the Markdown and the links as they are, and state no figure `now` does not state. Where a span compares with or computes from the figure, state the comparison with the new figure, or state the new figure without the computed words. Return every span by its id.",
        now: a.changes.map((change) => ({ sentence: change.now, page: change.url })),
        spans: a.spans.map((text, id) => ({ id, text })),
      },
    });
    const cents = cost.spentCents() - a.priorCents;
    if (written.kind === "unmeasured") return { texts: new Map(), cents };
    const texts = new Map<string, string>();
    for (const span of written.value.spans) if (a.spans[span.id] !== undefined && fits(span.text)) texts.set(a.spans[span.id]!, span.text.trim());
    return { texts, cents };
  });
}

/** What became of one page: its correcting version, or why the live page stays as it is this run. */
export interface PageOutcome {
  draftId: string | null;
  outcome: string;
  cents: number;
}

/** The page corrected and entered for review, or set aside with why where something is left or the battery stops it. */
export async function correctPage(a: {
  siteId: string;
  scanId: string;
  url: string;
  live: { draft: DraftRow; publishedAt: Date };
  words: LiveWords;
  mentions: readonly Mention[];
  changes: readonly FactChange[];
  world: Omit<RecheckWorld, "versionsAt">;
  language: Language;
  locale: Locale;
  now: Date;
  /** What this page's earlier tries spent, so its calls never pass `PAGE_CALL_C` in all. */
  priorCents: number;
}): Promise<PageOutcome> {
  const store = generateStore();
  const meta = (typeof a.live.draft.meta === "object" && a.live.draft.meta !== null ? a.live.draft.meta : {}) as Record<string, unknown>;
  const first = corrected(a.words, a.mentions, new Map());
  const marker = { sets: a.changes.map((change) => change.key), at: a.url, from: a.live.draft.id, changes: a.changes.map(({ old, was, now, url, readAt }) => ({ old, was, now, url, readAt })) };
  const factsUsed = Array.isArray(meta.factsUsed) ? meta.factsUsed.map((fact) => resourced(fact, a.changes, a.language)) : meta.factsUsed;
  const versionMeta = { ...meta, heading: first.words.heading, description: first.words.description, faq: first.words.faq, factsUsed, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : a.live.publishedAt.toISOString(), correction: marker };
  const grounded = resourced(a.live.draft.grounded_fact, a.changes, a.language);
  // The row is saved before any call, so a retried step finds it and buys nothing twice.
  const draftId = await store.insertDraft({ site_id: a.siteId, opportunity_id: a.live.draft.opportunity_id, state: "generating", title: first.words.title, body_md: first.words.body, grounded_fact: grounded, attribution: a.live.draft.attribution, scheduled_for: null, cost_cents: 0, meta: versionMeta });
  let cents = 0, entered = false;
  const { transition } = await import("@/lib/publish/machine");
  const aside = async (why: string): Promise<PageOutcome> => {
    await store.patchDraft(draftId, { cost_cents: cents });
    await transition(draftId, "needs_attention", { kind: "system", job: "draft/generate" }, { reason: why.startsWith("rules:") ? (why as `rules:${string}`) : (`step_failed:fact_${why}` as const) });
    console.log(JSON.stringify({ event: "fact_not_corrected", siteId: a.siteId, url: a.url, draftId, why }));
    return { draftId, outcome: `left:${why}`, cents };
  };
  // A version that throws before review is set aside, so it never holds its page as `generating`.
  return corrects().catch((error: unknown) => (entered ? Promise.reject(error) : aside("error")));
  async function corrects(): Promise<PageOutcome> {
    const call = await rewritten({ scanId: a.scanId, draftId, priorCents: a.priorCents, spans: [...new Set(first.left.map((mention) => mention.text))], changes: a.changes, language: a.language, locale: a.locale });
    cents = call.cents;
    const done = corrected(a.words, a.mentions, call.texts);
    if (done.left.length > 0) return aside([...new Set(done.left.map((mention) => mention.place))].join(","));
    const version: DraftRow = { ...a.live.draft, id: draftId, title: done.words.title, grounded_fact: grounded, rule_failures: null, hard_rule_attempts: 0, meta: { ...versionMeta, heading: done.words.heading, description: done.words.description, faq: done.words.faq } };
    const world = { ...a.world, now: a.now, versionsAt: { url: a.url, draftIds: await store.versionsAt(a.siteId, a.url) } };
    const checked = await checkStoredAt0(version, done.words.body, world);
    if (checked.kind !== "checked") return aside(checked.kind === "held" ? "title" : "no_page");
    // The battery's repairs may cut words the change never touched; a correction keeps the live page whole instead.
    const kept = unitsOf(checked.patch.body_md ?? ""), faq = (checked.patch.meta as { faq?: { question: string; answer: string }[] }).faq ?? [];
    if ([...unitsOf(done.words.body)].some((unit) => !kept.has(unit)) || done.words.faq.some((pair) => !faq.some((kept) => kept.question === pair.question && kept.answer === pair.answer))) return aside("repair");
    // Only a stop the correction adds holds back its true figure; one its live page fails today too is inherited.
    const own = stoppedBy(checked);
    const liveRun = own.length === 0 ? null : await checkStoredAt0({ ...a.live.draft, rule_failures: null, hard_rule_attempts: 0 }, a.words.body, world);
    const inherited = liveRun?.kind === "checked" ? own.filter((rule) => stoppedBy(liveRun).includes(rule)) : [];
    const meta = { ...(checked.patch.meta as Record<string, unknown>), ...(inherited.length === 0 ? {} : { correction: { ...marker, inherited } }) };
    await store.patchDraft(draftId, { ...checked.patch, meta, hard_rules_passed: own.length === inherited.length, title: done.words.title, cost_cents: call.cents });
    if (own.length > inherited.length) return aside(`rules:${own.filter((rule) => !inherited.includes(rule)).join(",")}`);
    const { enterReview, publishDueAt } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now });
    if (entry.kind !== "entered") return aside(entry.reason);
    entered = true;
    // The engines' date is the moment the corrected words go out; the planner's stays the live version's.
    const due = await publishDueAt(draftId);
    if (due !== null) await store.patchDraft(draftId, { meta: { ...meta, correctedAt: due.at.toISOString() } });
    console.log(JSON.stringify({ event: "fact_corrected", siteId: a.siteId, url: a.url, draftId, sets: marker.sets, cents: call.cents }));
    return { draftId, outcome: "corrected", cents: call.cents };
  }
}
