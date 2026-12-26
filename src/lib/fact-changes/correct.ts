// One live page corrected for the facts its business changed: a new version at its address, never
// an edit of the live row, with each mention swapped in code at 0¢, only what code cannot fix sent
// to one small call, and then the whole page read once for what today's facts and its sources no
// longer support, both inside `FACT_CORRECTION_CALL_C`. It keeps its live version's `datedAs`, so no
// planner clock restarts, and enters review on today's battery's verdict like any other version,
// never on the battery's repaired markdown.
import { z } from "zod";
import { CAPS, FACT_CORRECTION_CALL_C } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { fitCheck, type FitVerdict } from "@/lib/generate/claims/fit";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { urlKey } from "@/lib/generate/links/select";
import { factsOf } from "@/lib/generate/live-recheck";
import type { BatteryBasis } from "@/lib/generate/pipeline/battery";
import { forItsBuyers, pageBuyers } from "@/lib/generate/pipeline/buyers";
import { readPack, type PackInputs } from "@/lib/generate/pipeline/pack";
import { sentencesFor, withoutUnfit } from "@/lib/generate/pipeline/repair";
import { summedIn } from "@/lib/generate/pipeline/sums";
import { checkStoredAt0, stoppedBy, storedBasis, type RecheckWorld } from "@/lib/generate/recheck";
import type { MarketFactRead } from "@/lib/generate/rules/brief";
import { checkGrounding } from "@/lib/generate/rules/grounding";
import { isQuotation } from "@/lib/generate/rules/people";
import { leansBack } from "@/lib/generate/rules/standalone";
import { headingsOf, linksOf, renderOf, sourceBlocksOf, splitSentences, withoutReferenceLists } from "@/lib/generate/rules/text";
import { generateStore, type DraftRow } from "@/lib/generate/store";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import type { Actor } from "@/lib/publish/types";
import { squash, type FactChange } from "./detect";
import { TABLE_ROW, namesOld, undatedPrice, type LiveWords, type Mention } from "./match";

const BY: Actor = { kind: "system", job: "weekly/facts" };

/** One corrected place, in Markdown as it stood and as it stands. */
export interface Span {
  set: string;
  place: Mention["place"];
  from: string;
  to: string;
}

const swapAll = (text: string, from: string, to: string): string => text.split(from).join(to);

const mapped = (words: LiveWords, f: (text: string) => string): LiveWords => ({ title: f(words.title), heading: words.heading === null ? null : f(words.heading), description: words.description === null ? null : f(words.description), faq: words.faq.map((pair) => ({ question: f(pair.question), answer: f(pair.answer) })), body: f(words.body) });

/** The live words with each mention fixed: swapped or rewritten; what neither fixed is left as it stands. Each fixed
 *  place is marked first, so `whole` holds only where putting each original span back gives the live words byte for byte. */
export function corrected(words: LiveWords, mentions: readonly Mention[], rewritten: ReadonlyMap<string, string>): { words: LiveWords; left: Mention[]; whole: boolean; spans: Span[] } {
  let { title, heading, description, body } = words;
  let faq = words.faq.map((pair) => ({ ...pair }));
  const left: Mention[] = [], spans: Span[] = [];
  for (const mention of mentions) {
    const to = typeof mention.fix === "object" ? mention.fix.swap : rewritten.get(mention.text);
    if (to === undefined) {
      left.push(mention);
      continue;
    }
    const mark = `\u0000${spans.push({ set: mention.set, place: mention.place, from: mention.text, to }) - 1}\u0000`;
    if (mention.place === "title") title = mark;
    else if (mention.place === "heading") heading = mark;
    else if (mention.place === "description") description = mark;
    else if (mention.place === "question" || mention.place === "answer") faq = faq.map((pair) => ({ question: swapAll(pair.question, mention.text, mark), answer: swapAll(pair.answer, mention.text, mark) }));
    else if (mention.place === "cell") body = body.split("\n").map((line) => (TABLE_ROW.test(line) ? swapAll(line, mention.text, mark) : line)).join("\n");
    else body = swapAll(body, mention.text, mark);
  }
  const marked = { title, heading, description, faq, body }, put = (side: "from" | "to") => mapped(marked, (text) => text.replace(/\u0000(\d+)\u0000/g, (_, n: string) => spans[Number(n)]![side]));
  return { words: put("to"), left, spans, whole: JSON.stringify(put("from")) === JSON.stringify(mapped(words, (text) => text)) };
}

/** A page's structure: its headings, list items, table rows with their cells, and FAQ pairs. A removed false claim may take
 *  the list item it filled. */
const structureOf = (words: LiveWords, items: boolean): string =>
  JSON.stringify([words.faq.length, ...words.body.split("\n").flatMap((line) => {
    const mark = /^\s*(#{1,6}(?=\s)|\||[-*+](?=\s)|\d+[.)](?=\s))/.exec(line)?.[1];
    return mark === undefined ? [] : mark.startsWith("#") ? [mark] : mark === "|" ? [`|${line.split("|").length}`] : items ? ["-"] : [];
  })]);

/** A recorded source that states an old figure or item, read again as the new sentence and the page it was read on. */
function resourced<T>(value: T, changes: readonly FactChange[], language: Language): T {
  const passage = (value as { passage?: unknown } | null)?.passage;
  if (typeof passage !== "string") return value;
  const named = changes.find((each) => each.kind === "offering" && each.now !== "" && namesOld(passage, each));
  // A price still offered stays on its page as it was read.
  changes = changes.filter((each) => each.until === undefined);
  // Settings is no page a reader can open, so the passage keeps its own.
  if (named !== undefined) return { ...value, passage: named.now, ...(named.url.startsWith("/") ? {} : { url: named.url }), readAt: named.readAt };
  const change = changes.find((each) => figuresIn(passage, language, true).some((figure) => figure.kind === each.kind && figure.key === each.unit && figure.values.some((v) => each.old.includes(v))));
  return change === undefined ? value : { ...value, passage: change.now, url: change.url, readAt: change.readAt };
}

/** The places no swap fixed, rewritten to the new sentences by one Haiku call inside the page's `FACT_CORRECTION_CALL_C`; a
 *  rewrite stating a figure of the changed kind that no new sentence states, or still naming a changed item, is not used. */
export async function rewritten(a: { scanId: string; draftId: string; priorCents: number; spans: readonly string[]; rows?: ReadonlyMap<string, string>; titles?: readonly string[]; changes: readonly FactChange[]; language: Language; locale: Locale }): Promise<{ texts: Map<string, string>; cents: number }> {
  if (a.spans.length === 0 || a.priorCents >= FACT_CORRECTION_CALL_C) return { texts: new Map(), cents: 0 };
  const allowed = new Set(a.changes.flatMap((change) => figuresIn(change.now, a.language, true).flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`))));
  const changed = new Set(a.changes.map((change) => `${change.kind}|${change.unit}`));
  const offerings = a.changes.filter((change) => change.kind === "offering"), ending = a.changes.filter((change) => change.until !== undefined), titles = a.titles ?? [];
  for (const change of ending) for (const value of change.old) allowed.add(`${change.kind}|${change.unit}|${value}`);
  const valuesOf = (text: string, change: FactChange) => figuresIn(text, a.language, true).filter((figure) => figure.kind === change.kind && figure.key === change.unit).flatMap((figure) => figure.values);
  // Another price the span already gave, a competitor's or an agency's, is no figure this change brings.
  const kept = (from: string) => new Set(a.changes.flatMap((change) => valuesOf(from, change).filter((value) => !change.old.includes(value)).map((value) => `${change.kind}|${change.unit}|${value}`)));
  const dated = (text: string, from: string) => ending.every((change) => !undatedPrice(text, change, a.language) && !(titles.includes(from) && valuesOf(text, change).some((value) => change.old.includes(value))));
  const still = [...new Set(a.changes.flatMap((change) => change.still ?? []))];
  const fits = (text: string, from: string): boolean => (still.length > 0 && text.trim() === from.trim()) || text.trim() !== "" && !offerings.some((change) => namesOld(text, change)) && figuresIn(text, a.language, true).every((figure) => !changed.has(`${figure.kind}|${figure.key}`) || figure.values.some((value) => allowed.has(`${figure.kind}|${figure.key}|${value}`) || kept(from).has(`${figure.kind}|${figure.key}|${value}`))) && dated(text, from);
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", draftId: a.draftId, priorCents: a.priorCents, holdBackCents: CAPS.DRAFT_C - FACT_CORRECTION_CALL_C }, async (cost) => {
    const { llm } = await import("@/lib/llm");
    const written = await llm(cost, {
      site: "generate.fact_correct",
      tier: "haiku",
      schema: z.strictObject({ spans: z.array(z.strictObject({ id: z.number().int(), text: z.string() })) }),
      locale: a.locale,
      input: {
        task: "Each span is from a live page of this business and states a figure the business has since changed on its own site. Rewrite each span so it states what `now` says instead: change only the figures and the words that qualify them, keep every other word, the Markdown and the links as they are, and state no figure `now` does not state. Where a span compares with or computes from the figure, state the comparison with the new figure, or state the new figure without the computed words. Return every span by its id." +
          (offerings.length === 0 ? "" : " `dropped` lists what the business no longer offers or says: rewrite a span naming one so it no longer does, with what `now` says in its place or with nothing invented, and return an empty text where nothing true is left to say.") +
          (ending.length === 0 ? "" : " Each of `ending` is a price a new buyer is offered up to and including `until`, and then the other price of its `now`: rewrite a span so it is true before and after that day, giving the ending price, that day with its month and year, and the price a new buyer pays after it. A span in `titles` gives no price: leave it out and say what the reader gets.") +
          (still.length === 0 ? "" : " `still` are sentences other pages of the site state today with the old figure: where a span speaks of that other plan, product or tier and not of what `now` speaks of, return it unchanged. `row` is the table row a span stands in, which says what its figure is of."),
        now: a.changes.filter((change) => change.now !== "").map((change) => ({ sentence: change.now, page: change.url })),
        ...(offerings.length === 0 ? {} : { dropped: offerings.flatMap((change) => change.old) }),
        ...(ending.length === 0 ? {} : { ending: ending.map(({ old, unit, until, now }) => ({ price: old.map((value) => `${unit}${value}`), until, now })), titles: a.spans.flatMap((text, id) => (titles.includes(text) ? [id] : [])) }),
        ...(still.length === 0 ? {} : { still }),
        spans: a.spans.map((text, id) => ({ id, text, ...(still.length > 0 && a.rows?.has(text) ? { row: a.rows.get(text) } : {}) })),
      },
    });
    const cents = cost.spentCents() - a.priorCents;
    if (written.kind === "unmeasured") return { texts: new Map(), cents };
    const texts = new Map<string, string>();
    for (const span of written.value.spans) if (a.spans[span.id] !== undefined && fits(span.text, a.spans[span.id]!)) texts.set(a.spans[span.id]!, span.text.trim());
    return { texts, cents };
  });
}

/** The page of the site an address names, as last read; `undefined` where today's read does not hold it. */
const readToday = (url: unknown, facts: RecheckWorld["facts"]) => (typeof url === "string" ? facts.find((sourced) => urlKey(sourced.fact.url) === urlKey(url)) : undefined);

/** Whether a recorded passage's own page, as last read, no longer states it. A page not read says nothing either way. */
function isOld(fact: unknown, facts: RecheckWorld["facts"]): boolean {
  const { passage, url } = (fact ?? {}) as { passage?: unknown; url?: unknown }, page = readToday(url, facts);
  return typeof passage === "string" && page !== undefined && checkGrounding({ grounded: { ...page.fact, passage }, sourceText: page.sourceText }) !== null;
}

/** The pack with the business as it stands today: its confirmed profile, without the terms it gives only
 *  its other buyers, and no passage its page no longer states, and each sum `spans` ran again in place of the old one. */
export function packToday(pack: unknown, world: Pick<RecheckWorld, "facts" | "profile" | "site" | "opportunity">, spans: readonly Pick<Span, "from" | "to">[] = []): { facts: unknown[] } | undefined {
  if (!Array.isArray((pack as { facts?: unknown } | undefined)?.facts)) return undefined;
  const { fitFact, worked, ...held } = pack as { facts: unknown[]; fitFact?: unknown; worked?: string[]; business?: { market?: Record<string, unknown> | null } };
  const profile = world.profile == null ? null : forItsBuyers({ facts: world.facts, profile: world.profile }, pageBuyers({ site: world.site, opportunity: world.opportunity, market: (held.business?.market ?? null) as PackInputs["market"], profile: world.profile })).profile;
  const sums = (side: "from" | "to") => spans.flatMap((span) => summedIn(span[side])?.is ?? []), gone = sums("from");
  return { ...held, ...(worked === undefined ? {} : { worked: [...new Set([...worked.filter((is) => !gone.includes(is)), ...sums("to")])] }), ...(fitFact === undefined || isOld(fitFact, world.facts) ? {} : { fitFact }), ...(profile === null ? {} : { profile }), facts: held.facts.filter((fact) => !isOld(fact, world.facts)) };
}

const EMPTY_BOX_RE = /^:::[\w-]+[ \t]*\n+:::[ \t]*$/m;

/** The whole article, its questions included, read once against today's facts and its stored sources: the words without each
 *  sentence neither supports. Code finds a figure only `old` own passages state and a quote the site no longer holds, the fit check the
 *  rest; where that call has no room or no answer nothing goes for it. A sentence whose loss would take a heading or empty
 *  the short answer stays, and so does one this correction wrote (`ours`). */
export async function supported(cost: CostContext, a: { words: LiveWords; basis: BatteryBasis; language: Language; ours: readonly string[]; old: readonly string[]; stored: readonly MarketFactRead[] }): Promise<{ words: LiveWords; dropped: string[]; fit: FitVerdict["state"] }> {
  const { words, language, basis: { pack, site, brief, facts } } = a, markdown = withoutReferenceLists(words.body);
  const fit = await fitCheck(cost, { title: words.title, markdown, businessName: site.businessName, domain: site.domain, titleOwed: true, faq: words.faq, facts: brief.facts, claims: brief.marketFacts?.length ? brief.marketFacts : a.stored, knowledge: pack.profile ?? undefined, market: pack.business.market });
  const quotes = sourceBlocksOf(markdown).filter((block) => block.quoted).map((block) => block.raw).filter((raw) => linksOf(raw).some((url) => readToday(url, facts) !== undefined) && !isQuotation(raw, facts.map((sourced) => sourced.sourceText)));
  // A figure untraced before today's facts too was read from a source the pack does not hold, so it is not called old.
  const untraced = (facts: readonly string[]) => sentencesFor(markdown, { rule: "traceable_numerals" }, { ...brief, facts }, "", words.faq), always = untraced([...brief.facts, ...a.old]);
  const failing = [...new Set([...(fit.state === "failed" ? fit.sentences : []), ...untraced(brief.facts).filter((sentence) => !always.includes(sentence))])].filter((sentence) => !a.ours.some((own) => sentence.includes(own)));
  const without = (text: string, sentence: string) => withoutUnfit(text, [sentence], undefined, undefined, (piece) => leansBack("", piece, language)).markdown;
  const dropped = new Set<string>();
  const take = (from: string, to: string, sentence: string): string => (to === from || EMPTY_BOX_RE.test(to) || headingsOf(to).join("\n") !== headingsOf(from).join("\n") ? from : (dropped.add(sentence), to));
  let { body, faq } = words;
  for (const quote of quotes) {
    const at = body.indexOf(quote), above = body.slice(0, at).trimEnd(), lead = above.endsWith(":") ? splitSentences(above.slice(above.lastIndexOf("\n") + 1)).at(-1)! : "";
    // The sentence that led into the quote goes with it.
    body = take(body, `${above.slice(0, above.length - lead.length).trimEnd()}\n\n${body.slice(at + quote.length).trimStart()}`, quote);
  }
  for (const sentence of failing) {
    body = take(body, without(body, sentence), sentence);
    faq = faq.map((pair) => ({ ...pair, answer: take(pair.answer, without(pair.answer, sentence), sentence) })).filter((pair) => pair.answer.trim() !== "");
  }
  return { words: { ...words, body, faq }, dropped: [...dropped], fit: fit.state };
}

/** What became of one page: its correcting version, or why the live page stays as it is this run. */
export interface PageOutcome {
  draftId: string | null;
  outcome: string;
  cents: number;
  /** What changed, on a page corrected. */
  spans?: readonly Span[];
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
  world: RecheckWorld;
  language: Language;
  locale: Locale;
  now: Date;
  /** What this page's earlier tries spent, so its calls never pass `FACT_CORRECTION_CALL_C` in all. */
  priorCents: number;
  /** A false claim goes at the next publish time, not after the customer's window. */
  windowless?: boolean;
}): Promise<PageOutcome> {
  const store = generateStore();
  const meta = (typeof a.live.draft.meta === "object" && a.live.draft.meta !== null ? a.live.draft.meta : {}) as Record<string, unknown>;
  const first = corrected(a.words, a.mentions, new Map());
  const marker = { sets: a.changes.map((change) => change.key), at: a.url, from: a.live.draft.id, changes: a.changes.map(({ old, was, now, url, readAt }) => ({ old, was, now, url, readAt })) };
  const factsUsed = Array.isArray(meta.factsUsed) ? meta.factsUsed.map((fact) => resourced(fact, a.changes, a.language)).filter((fact) => !isOld(fact, a.world.facts)) : meta.factsUsed;
  // The new sentence joins what the page was written from, so the figure check can trace the price it brings.
  const pack = packToday(meta.pack, a.world, first.spans), read = a.changes.filter((change) => change.now !== "" && !change.url.startsWith("/")).map(({ now, url, readAt }) => ({ passage: now, url, readAt }));
  const versionMeta = { ...meta, ...(pack === undefined ? {} : { pack: { ...pack, facts: [...pack.facts, ...read] } }), heading: first.words.heading, description: first.words.description, faq: first.words.faq, factsUsed, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : a.live.publishedAt.toISOString(), correction: marker };
  const grounded = resourced(a.live.draft.grounded_fact, a.changes, a.language);
  // The row is saved before any call, so a retried step finds it and buys nothing twice.
  const draftId = await store.insertDraft({ site_id: a.siteId, opportunity_id: a.live.draft.opportunity_id, state: "generating", title: first.words.title, body_md: first.words.body, grounded_fact: grounded, attribution: a.live.draft.attribution, scheduled_for: null, meta: versionMeta });
  let cents = 0, entered = false;
  const { transition } = await import("@/lib/publish/machine");
  const aside = async (why: string): Promise<PageOutcome> => {
    await transition(draftId, "needs_attention", BY, { reason: why.startsWith("rules:") ? (why as `rules:${string}`) : (`step_failed:fact_${why}` as const) });
    console.log(JSON.stringify({ event: "fact_not_corrected", siteId: a.siteId, url: a.url, draftId, why }));
    return { draftId, outcome: `left:${why}`, cents };
  };
  // A version that throws before review is set aside, so it never holds its page as `generating`.
  return corrects().catch((error: unknown) => (entered ? Promise.reject(error) : aside("error")));
  async function corrects(): Promise<PageOutcome> {
    const call = await rewritten({ scanId: a.scanId, draftId, priorCents: a.priorCents, spans: [...new Set(first.left.map((mention) => mention.text))], rows: new Map(first.left.flatMap((mention) => (mention.row === undefined ? [] : [[mention.text, mention.row]]))), titles: first.left.filter((mention) => mention.place === "title" || mention.place === "heading").map((mention) => mention.text), changes: a.changes, language: a.language, locale: a.locale });
    cents = call.cents;
    const done = corrected(a.words, a.mentions, call.texts);
    if (done.left.length > 0 || !done.whole) return aside(done.whole ? [...new Set(done.left.map((mention) => mention.place))].join(",") : "spans");
    if (structureOf(done.words, a.windowless !== true) !== structureOf(a.words, a.windowless !== true)) return aside("structure");
    const spans = done.spans.filter((span) => span.from !== span.to);
    // Each place speaks of what the site still states elsewhere: the live page is right as it is.
    if (spans.length === 0) {
      await transition(draftId, "skipped", BY, { at: a.now, reason: "step_failed:fact_unchanged" });
      return { draftId, outcome: "left:unchanged", cents };
    }
    const world = { ...a.world, now: a.now }, row = { ...a.live.draft, id: draftId, title: done.words.title, grounded_fact: grounded, rule_failures: null, hard_rule_attempts: 0 };
    // A removed claim about a rival waits for no call; every other version is read whole.
    const whole = a.windowless === true ? null : await wholeArticle(done.words, spans, row);
    const tried = whole === null || whole.dropped.length === 0 ? null : await judge(whole.words, whole.dropped);
    // A sentence whose loss the page's own checks stop stays: the changed fact is never held for it.
    const version = tried !== null && tried.why === undefined && tried.added.length === 0 ? tried : await judge(done.words, []);
    if (version.why !== undefined) return aside(version.why);
    const { meta: judgedMeta, checked, added, words } = version;
    await store.patchDraft(draftId, { body_md: words.body, meta: judgedMeta, claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: added.length === 0, title: words.title });
    if (added.length > 0) return aside(`rules:${added.join(",")}`);
    const { enterReview, publishDueAt } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now, by: BY, windowless: a.windowless === true });
    if (entry.kind !== "entered") return aside(entry.reason);
    entered = true;
    // The engines' date is the moment the corrected words go out; the planner's stays the live version's.
    const due = await publishDueAt(draftId);
    if (due !== null) await store.patchDraft(draftId, { meta: { ...judgedMeta, correctedAt: due.at.toISOString() } });
    console.log(JSON.stringify({ event: "fact_corrected", siteId: a.siteId, url: a.url, draftId, sets: marker.sets, cents, read: whole?.fit ?? "none", dropped: judgedMeta.correction.unsupported?.length ?? 0 }));
    return { draftId, outcome: "corrected", cents, spans };

    async function wholeArticle(words: LiveWords, spans: readonly Span[], row: DraftRow) {
      const pack = readPack(versionMeta), prior = a.priorCents + cents;
      if (pack === null || prior >= FACT_CORRECTION_CALL_C) return null;
      const basis = await storedBasis({ ...row, meta: versionMeta }, pack, world), ours = spans.map((span) => squash(renderOf(span.to))).filter((text) => text !== "");
      const read = await withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", draftId, priorCents: prior, holdBackCents: CAPS.DRAFT_C - FACT_CORRECTION_CALL_C }, async (cost) => ({ ...(await supported(cost, { words, basis, language: a.language, ours, old: [...(readPack(meta)?.facts ?? []).map((fact) => fact.passage), ...(readPack(meta)?.worked ?? [])], stored: factsOf(meta.marketFacts) })), spent: cost.spentCents() - prior }));
      cents += read.spent;
      return read;
    }

    /** One text of the version under today's battery: the stops it adds to the live page's own. */
    async function judge(words: LiveWords, unsupported: readonly string[]) {
      const correction: { spans: Span[]; unsupported?: readonly string[]; inherited?: string[] } = { ...marker, spans, ...(unsupported.length === 0 ? {} : { unsupported }) };
      const own = { ...versionMeta, heading: words.heading, description: words.description, faq: words.faq, correction };
      const checked = await checkStoredAt0({ ...row, meta: own }, words.body, world, a.words.title);
      if (checked.kind !== "checked") return { why: checked.kind === "held" ? "title" : "no_page" };
      // The verdict is on the battery's mended copy, so a span this correction wrote that the mending cut was never judged.
      const texts = (body: string, faq: readonly { question: string; answer: string }[]) => [body, ...faq.flatMap((pair) => [pair.question, pair.answer])].join("\u0000");
      const judged = texts(checked.patch.body_md ?? "", (checked.patch.meta as { faq?: { question: string; answer: string }[] }).faq ?? []), ours = texts(words.body, words.faq);
      if (spans.some((span) => span.to !== "" && !["title", "heading", "description"].includes(span.place) && judged.split(span.to).length < ours.split(span.to).length)) return { why: "repair" };
      // Only a stop the correction adds holds back its true figure; one its live page fails today, on the same facts, is inherited.
      const stops = stoppedBy(checked);
      const liveRun = stops.length === 0 ? null : await checkStoredAt0({ ...a.live.draft, rule_failures: null, hard_rule_attempts: 0, meta: { ...meta, ...("pack" in versionMeta ? { pack: versionMeta.pack } : {}) } }, a.words.body, world, a.words.title);
      const inherited = liveRun?.kind === "checked" ? stops.filter((rule) => stoppedBy(liveRun).includes(rule)) : [];
      return { words, checked, added: stops.filter((rule) => !inherited.includes(rule)), meta: { ...own, checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { ...correction, ...(inherited.length === 0 ? {} : { inherited }) } } };
    }
  }
}
