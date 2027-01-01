// One live page corrected for the facts its business changed: a new version at its address, never
// an edit of the live row, with each mention swapped in code at 0¢, only what code cannot fix sent
// to one small call, and nothing else changed: a figure or quote elsewhere
// that its site no longer states is logged at 0¢. It keeps its live version's `datedAs`, so no
// planner clock restarts, and enters review on today's battery's verdict like any other version,
// never on the battery's repaired markdown.
import { z } from "zod";
import { CAPS, FACT_CORRECTION_CALL_C, FACT_CORRECTION_GROUP } from "@/lib/config/constants";
import { withCostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { urlKey } from "@/lib/generate/links/select";
import type { BatteryBasis } from "@/lib/generate/pipeline/battery";
import { forItsBuyers, pageBuyers } from "@/lib/generate/pipeline/buyers";
import { readPack, type PackInputs } from "@/lib/generate/pipeline/pack";
import { sentencesFor } from "@/lib/generate/pipeline/repair";
import { summedIn } from "@/lib/generate/pipeline/sums";
import { checkStoredAt0, stoppedBy, storedBasis, type RecheckWorld } from "@/lib/generate/recheck";
import { checkGrounding } from "@/lib/generate/rules/grounding";
import { isQuotation } from "@/lib/generate/rules/people";
import { linksOf, sourceBlocksOf, withoutReferenceLists } from "@/lib/generate/rules/text";
import { generateStore, type DraftRow } from "@/lib/generate/store";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import type { Actor } from "@/lib/publish/types";
import { samePeriod, type FactChange } from "./detect";
import { poolToday } from "./rival";
import { TABLE_ROW, freshOf, mentionsOn, namesEnd, namesOld, nextOf, paidPrices, withSums, type LiveWords, type Mention, type Whose } from "./match";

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
  // Cells first: they are found by line, and a sentence over two lines becomes one mark.
  for (const mention of [...mentions.filter((each) => each.place === "cell"), ...mentions.filter((each) => each.place !== "cell")]) {
    const written = rewritten.get(mention.text), to = typeof mention.fix === "object" ? mention.fix.swap : written === undefined ? undefined : withSums(written, mention.sums ?? []);
    if (to === undefined) {
      left.push(mention);
      continue;
    }
    // Marked, a place that stays would hide a longer one that holds its words.
    if (to === mention.text) continue;
    const mark = `\u0000${spans.push({ set: mention.set, place: mention.place, from: mention.text, to }) - 1}\u0000`;
    if (mention.place === "title") title = mark;
    else if (mention.place === "heading") heading = mark;
    else if (mention.place === "description") description = mark;
    else if (mention.place === "question" || mention.place === "answer") faq = faq.map((pair) => ({ question: swapAll(pair.question, mention.text, mark), answer: swapAll(pair.answer, mention.text, mark) }));
    else if (mention.place === "cell") body = body.split("\n").map((line, n) => (!TABLE_ROW.test(line) ? line : mention.at === undefined ? swapAll(line, mention.text, mark) : line.split("|").map((cell, at) => (mention.at!.some(([row, column]) => row === n && column === at - 1) ? swapAll(cell, mention.text, mark) : cell)).join("|"))).join("\n");
    else body = swapAll(body, mention.text, mark);
  }
  const marked = { title, heading, description, faq, body }, put = (side: "from" | "to") => mapped(marked, (text) => text.replace(/\u0000(\d+)\u0000/g, (_, n: string) => spans[Number(n)]![side]));
  return { words: put("to"), left, spans: [...spans.filter((span) => span.place !== "cell"), ...spans.filter((span) => span.place === "cell")], whole: JSON.stringify(put("from")) === JSON.stringify(mapped(words, (text) => text)) };
}

/** A page's structure: its headings, list items, table rows with their cells, and FAQ pairs. */
const structureOf = (words: LiveWords): string =>
  JSON.stringify([words.faq.length, ...words.body.split("\n").flatMap((line) => {
    const mark = /^\s*(#{1,6}(?=\s)|\||[-*+](?=\s)|\d+[.)](?=\s))/.exec(line)?.[1];
    return mark === undefined ? [] : mark.startsWith("#") ? [mark] : mark === "|" ? [`|${line.split("|").length}`] : ["-"];
  })]);

/** Whether a correction left a title, an answer, a heading, a list item or a table cell with no words. */
function emptied(before: LiveWords, after: LiveWords): boolean {
  const own = (words: LiveWords) => [words.title, words.heading, words.description, ...words.faq.flatMap((pair) => [pair.question, pair.answer])], was = own(before);
  const bare = (body: string) => body.split("\n").reduce((sum, line) => sum + (TABLE_ROW.test(line) ? line.split("|").filter((cell) => cell.trim() === "").length : /^\s*(?:#{1,6}|[-*+]|\d+[.)]|>)\s*$/.test(line) ? 1 : 0), 0);
  return own(after).some((text, at) => (text ?? "").trim() === "" && (was[at] ?? "").trim() !== "") || bare(after.body) > bare(before.body);
}

/** A recorded source that states an old figure or item, read again as the new sentence and the page it was read on. */
function resourced<T>(value: T, changes: readonly FactChange[], language: Language): T {
  const passage = (value as { passage?: unknown } | null)?.passage;
  if (typeof passage !== "string") return value;
  const named = changes.find((each) => each.kind === "offering" && each.now !== "" && namesOld(passage, each));
  // Settings is no page a reader can open, so the passage keeps its own.
  if (named !== undefined) return { ...value, passage: named.now, ...(named.url.startsWith("/") ? {} : { url: named.url }), readAt: named.readAt };
  const change = changes.find((each) => figuresIn(passage, language, true).some((figure) => figure.kind === each.kind && figure.key === each.unit && figure.values.some((v) => each.old.includes(v))) && samePeriod([passage], each, language));
  return change === undefined ? value : { ...value, passage: change.now, url: change.url, readAt: change.readAt };
}

/** The places in the groups one call each rewrites. */
function groupsOf(spans: readonly string[]): { id: number; text: string }[][] {
  const groups: { id: number; text: string }[][] = [];
  let chars = 0;
  spans.forEach((text, id) => {
    if (id === 0 || groups.at(-1)!.length === FACT_CORRECTION_GROUP.places || chars + text.length > FACT_CORRECTION_GROUP.chars) {
      groups.push([]);
      chars = 0;
    }
    chars += text.length;
    groups.at(-1)!.push({ id, text });
  });
  return groups;
}

/** The places no swap fixed, rewritten to the new sentences by one Haiku call a group, all inside the page's `FACT_CORRECTION_CALL_C`; a
 *  rewrite stating a figure of the changed kind that no new sentence states, or still naming a changed item, is not used.
 *  Of an ended offer, one still giving its price, its last day or an amount worked out from it is not used either, and a
 *  place comes back word for word only where the call says why it stays true, or where it only stands `beside` one. */
export async function rewritten(a: { scanId: string; draftId: string; priorCents: number; spans: readonly string[]; rows?: ReadonlyMap<string, string>; beside?: ReadonlySet<string>; worked?: ReadonlyMap<string, readonly string[]>; changes: readonly FactChange[]; language: Language; locale: Locale }): Promise<{ texts: Map<string, string>; cents: number }> {
  if (a.spans.length === 0 || a.priorCents >= FACT_CORRECTION_CALL_C) return { texts: new Map(), cents: 0 };
  // The call is told what holds after a price ends, never the ending price beside it.
  const nextsOf = (change: FactChange) => {
    const told = change.old.flatMap((old) => nextOf(change, [old], a.language) ?? []);
    return [...new Map((told.length > 0 ? told : freshOf(change, a.language).filter((price) => price.per !== "?")).map((price) => [`${price.raw}|${price.per}`, price])).values()];
  };
  const nowOf = (change: FactChange) => (change.until === undefined ? change.now : nextsOf(change).map((price, _, all) => (all.length > 1 && price.per !== "" ? `${price.raw} (${price.per})` : price.raw)).join(" / "));
  const allowed = new Set(a.changes.flatMap((change) => figuresIn(nowOf(change), a.language, true).flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`))));
  const changed = new Set(a.changes.map((change) => `${change.kind}|${change.unit}`));
  const offerings = a.changes.filter((change) => change.kind === "offering");
  const valuesOf = (text: string, change: FactChange) => figuresIn(text, a.language, true).filter((figure) => figure.kind === change.kind && figure.key === change.unit).flatMap((figure) => figure.values);
  // Another price the span already gave, a competitor's or an agency's, is no figure this change brings.
  const kept = (from: string) => new Set(a.changes.flatMap((change) => valuesOf(from, change).filter((value) => !change.old.includes(value)).map((value) => `${change.kind}|${change.unit}|${value}`)));
  // A price the site gives by the year is never told by the month.
  const paidAs = (text: string, from: string) => a.changes.filter((change) => change.kind === "price").every((change) => paidPrices(text, change.unit, a.language).every((price) => {
    const given = freshOf(change, a.language).filter((fresh) => fresh.values.some((value) => price.values.includes(value)));
    return ["", "?"].includes(price.per) || given.length === 0 || given.some((fresh) => ["", price.per].includes(fresh.per)) || price.values.some((value) => kept(from).has(`price|${change.unit}|${value}`));
  }));
  const over = a.changes.filter((change) => change.until !== undefined);
  const priced = (text: string) => over.some((change) => valuesOf(text, change).some((value) => change.old.includes(value)));
  const ended = (text: string, from: string) => priced(text) || over.some((change) => namesEnd(text, change.until!) || valuesOf(text, change).some((value) => a.worked?.get(from)?.includes(value) === true));
  // A place that states another change too is never true as it stands.
  const others = (text: string) => a.changes.some((change) => change.until === undefined && (change.kind === "offering" ? namesOld(text, change) : valuesOf(text, change).some((value) => change.old.includes(value))));
  const stays = (text: string, from: string, why?: "holders" | "other") => text.trim() === from.trim() && !others(from) && (why === "holders" || (why === "other" && !priced(from)) || (a.beside?.has(from) === true));
  const still = [...new Set(a.changes.flatMap((change) => change.still ?? []))];
  const fits = (text: string, from: string): boolean => !ended(text, from) && paidAs(text, from) && (still.length > 0 && text.trim() === from.trim() || (text.trim() !== "" || over.length > 0) && !offerings.some((change) => namesOld(text, change)) && figuresIn(text, a.language, true).every((figure) => !changed.has(`${figure.kind}|${figure.key}`) || figure.values.some((value) => allowed.has(`${figure.kind}|${figure.key}|${value}`) || kept(from).has(`${figure.kind}|${figure.key}|${value}`))));
  return withCostContext({ scanId: a.scanId, cap: "DRAFT", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", draftId: a.draftId, priorCents: a.priorCents, holdBackCents: CAPS.DRAFT_C - FACT_CORRECTION_CALL_C }, async (cost) => {
    const { llm } = await import("@/lib/llm");
    const texts = new Map<string, string>();
    for (const group of groupsOf(a.spans)) {
      const written = await llm(cost, {
        site: "generate.fact_correct",
        tier: "haiku",
        schema: z.strictObject({ spans: z.array(z.strictObject({ id: z.number().int(), text: z.string(), stays: z.enum(["holders", "other"]).optional() })) }),
        locale: a.locale,
        input: {
          task: "Each span is from a live page of this business and states a figure the business has since changed on its own site. Rewrite each span so it states what `now` says instead: change only the figures and the words that qualify them, keep every other word, the Markdown and the links as they are, and state no figure `now` does not state. Where a span compares with or computes from the figure, state the comparison with the new figure, or state the new figure without the computed words. Return every span by its id." +
            (offerings.length === 0 ? "" : " `dropped` lists what the business no longer offers or says: rewrite a span naming one so it no longer does, with what `now` says in its place or with nothing invented, and return an empty text where nothing true is left to say.") +
            (still.length === 0 ? "" : " `still` are sentences other pages of the site state today with the old figure: where a span speaks of that other plan, product or tier and not of what `now` speaks of, return it unchanged. `row` is the table row a span stands in, which says what its figure is of.") +
            (over.length === 0 ? "" : " Each of `over` is an offer that has ended: its `price` was open to new buyers up to and including `until`, and a new buyer now pays `now`. Rewrite a span so all of it is true after that day: give the new price, and take out whatever belonged to the offer alone, never moving it to the new price: its last day and any call to start by it, a promise to keep, lock or hold its price, what it saved, and any amount worked out from it. Name neither day. Give an empty text where nothing is left to say. Return a span word for word only with `stays`: `holders` where the old price or day is said only of customers who already have that price and the sentence is still true of them, `other` where its day or amount is not this offer's. A span marked `beside` stands next to one that tells of the offer: return it only where it leans on the offer, as in 'that price', and must change; leave it out otherwise. `row` is every table row a span stands in, each under its heading row: leave the span out where no one answer is right in all of them."),
          now: a.changes.filter((change) => change.now !== "").map((change) => ({ sentence: nowOf(change), page: change.url })),
          ...(offerings.length === 0 ? {} : { dropped: offerings.flatMap((change) => change.old) }),
          ...(still.length === 0 ? {} : { still }),
          ...(over.length === 0 ? {} : { over: [...new Map(over.map((change) => { const offer = { price: change.old.map((value) => `${change.unit}${value}`).join(" / "), until: change.until, now: nowOf(change) }; return [JSON.stringify(offer), offer]; })).values()] }),
          spans: group.map(({ id, text }) => ({ id, text, ...(still.length + over.length > 0 && a.rows?.has(text) ? { row: a.rows.get(text) } : {}), ...(a.beside?.has(text) ? { beside: true } : {}) })),
        },
      });
      // A page is corrected whole or not at all, so nothing more is bought for it.
      if (written.kind === "unmeasured") break;
      for (const { id, text: from } of group) {
        const said = written.value.spans.filter((span) => span.id === id);
        for (const { text, stays: why } of said) {
          if (stays(text, from, why)) texts.set(from, from);
          else if (fits(text, from)) texts.set(from, text.trim());
        }
        if (said.length === 0 && a.beside?.has(from)) texts.set(from, from);
      }
    }
    return { texts, cents: cost.spentCents() - a.priorCents };
  });
}

/** The page of the site an address names, as last read; `undefined` where today's read does not hold it. */
const readToday = (url: unknown, facts: RecheckWorld["facts"]) => (typeof url === "string" ? facts.find((sourced) => urlKey(sourced.fact.url) === urlKey(url)) : undefined);

/** Whether a recorded passage's own page, as last read, no longer states it: one reworded with each of its figures kept is
 *  still stated. A page not read says nothing either way. */
function isOld(fact: unknown, facts: RecheckWorld["facts"], language: Language): boolean {
  const { passage, url } = (fact ?? {}) as { passage?: unknown; url?: unknown }, page = readToday(url, facts);
  if (typeof passage !== "string" || page === undefined || checkGrounding({ grounded: { ...page.fact, passage }, sourceText: page.sourceText }) === null) return false;
  const stated = (text: string) => figuresIn(text, language, true).flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`)), figures = stated(passage), held = new Set(stated(page.sourceText));
  return figures.length === 0 || figures.some((figure) => !held.has(figure));
}

/** The pack with the business as it stands today: its confirmed profile, without the terms it gives only
 *  its other buyers, and no passage its page no longer states, and each sum `spans` ran again in place of the old one. */
export function packToday(pack: unknown, world: Pick<RecheckWorld, "facts" | "profile" | "site" | "opportunity">, language: Language, spans: readonly Pick<Span, "from" | "to">[] = []): { facts: unknown[]; ownPrice?: undefined } | undefined {
  if (!Array.isArray((pack as { facts?: unknown } | undefined)?.facts)) return undefined;
  const { fitFact, worked, ...held } = pack as { facts: unknown[]; fitFact?: unknown; worked?: string[]; business?: { market?: Record<string, unknown> | null } };
  const profile = world.profile == null ? null : forItsBuyers({ facts: world.facts, profile: world.profile }, pageBuyers({ site: world.site, opportunity: world.opportunity, market: (held.business?.market ?? null) as PackInputs["market"], profile: world.profile })).profile;
  const sums = (side: "from" | "to") => spans.flatMap((span) => summedIn(span[side])?.is ?? []), gone = sums("from");
  // The price it was written with may be the one that changed, so its sums are not run over it again.
  return { ...held, ownPrice: undefined, ...(worked === undefined ? {} : { worked: [...new Set([...worked.filter((is) => !gone.includes(is)), ...sums("to")])] }), ...(fitFact === undefined || isOld(fitFact, world.facts, language) ? {} : { fitFact }), ...(profile === null ? {} : { profile }), facts: held.facts.filter((fact) => !isOld(fact, world.facts, language)).map((fact) => (isOld({ ...(fact as object), passage: (fact as { before?: unknown }).before }, world.facts, language) ? { ...(fact as object), before: undefined } : fact)) };
}

/** The figures and quotes of the whole article only a passage its site no longer states carried, for the record: a correction
 *  changes the places that state its changed fact and nothing else. A figure untraced before too came from a source the pack does not hold. */
export function unsupported(words: LiveWords, { brief, facts }: Pick<BatteryBasis, "brief" | "facts">, old: readonly string[]): string[] {
  const markdown = withoutReferenceLists(words.body), untraced = (from: readonly string[]) => sentencesFor(markdown, { rule: "traceable_numerals" }, { ...brief, facts: from }, "", words.faq);
  const quotes = sourceBlocksOf(markdown).filter((block) => block.quoted).map((block) => block.raw).filter((raw) => linksOf(raw).some((url) => readToday(url, facts) !== undefined) && !isQuotation(raw, facts.map((sourced) => sourced.sourceText)));
  const always = new Set(untraced([...brief.facts, ...old]));
  return [...new Set([...quotes, ...untraced([...brief.facts, ...facts.map((sourced) => sourced.fact.passage)]).filter((sentence) => !always.has(sentence))])];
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
  /** The pair the page was written for. */
  locale: Locale;
  now: Date;
  /** What this page's earlier tries spent, so its calls never pass `FACT_CORRECTION_CALL_C` in all. */
  priorCents: number;
  whose: Whose;
}): Promise<PageOutcome> {
  const store = generateStore();
  const meta = (typeof a.live.draft.meta === "object" && a.live.draft.meta !== null ? a.live.draft.meta : {}) as Record<string, unknown>;
  const first = corrected(a.words, a.mentions, new Map());
  // A price's own last day: its correction goes live when that has passed, never before. One already over keeps the customer's window.
  const ends = a.changes.find((change) => change.until !== undefined && change.offer === undefined)?.until;
  // An offer's end stands under the offer's own set too, so one stop holds for both.
  const marker = { sets: [...new Set(a.changes.flatMap((change) => (change.offer === undefined ? [change.key] : [change.key, change.offer])))], at: a.url, from: a.live.draft.id, changes: a.changes.map(({ old, was, now, url, readAt, until, offer }) => ({ old, was, now, url, readAt, ...(until === undefined || offer !== undefined ? {} : { until }) })), ...(ends === undefined ? {} : { until: ends }) };
  const factsUsed = Array.isArray(meta.factsUsed) ? meta.factsUsed.map((fact) => resourced(fact, a.changes, a.locale.language)).filter((fact) => !isOld(fact, a.world.facts, a.locale.language)) : meta.factsUsed;
  // A competitor's words are read again in the competitors' pool, never among the business's own facts.
  const theirs = a.changes.filter((change) => change.kind === "rival" && change.now !== "");
  // The new sentence joins what the page was written from, so the figure check can trace the price it brings.
  const pack = packToday(meta.pack, a.world, a.locale.language, first.spans), read = a.changes.filter((change) => change.kind !== "rival" && change.now !== "" && !change.url.startsWith("/")).map(({ now, url, readAt }) => ({ passage: now, url, readAt }));
  const versionMeta = { ...meta, ...(pack === undefined ? {} : { pack: { ...pack, facts: [...pack.facts, ...read], ...(theirs.length === 0 ? {} : { claims: poolToday((pack as { claims?: unknown }).claims, theirs) }) } }), ...(theirs.length === 0 ? {} : { marketFacts: poolToday(meta.marketFacts, theirs) }), heading: first.words.heading, description: first.words.description, faq: first.words.faq, factsUsed, datedAs: typeof meta.datedAs === "string" ? meta.datedAs : a.live.publishedAt.toISOString(), correction: marker };
  const grounded = resourced(a.live.draft.grounded_fact, a.changes, a.locale.language);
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
    const call = await rewritten({ scanId: a.scanId, draftId, priorCents: a.priorCents, spans: [...new Set(first.left.map((mention) => mention.text))], rows: new Map(first.left.flatMap((mention) => (mention.row === undefined ? [] : [[mention.text, mention.row]]))), beside: new Set(first.left.flatMap((mention) => (mention.beside === true ? [mention.text] : []))), worked: new Map(first.left.flatMap((mention) => (mention.worked === undefined ? [] : [[mention.text, mention.worked]]))), changes: a.changes, language: a.locale.language, locale: a.locale });
    cents = call.cents;
    const done = corrected(a.words, a.mentions, call.texts);
    if (done.left.length > 0 || !done.whole) return aside(done.whole ? [...new Set(done.left.map((mention) => mention.place))].join(",") : "spans");
    // An offer that has ended is told nowhere on the page but where the call said why it stays true.
    const over = a.changes.filter((change) => change.until !== undefined);
    if (over.length > 0 && emptied(a.words, done.words)) return aside("emptied");
    if (over.length > 0 && mentionsOn(done.words, over, a.whose, a.locale.language).some((mention) => mention.beside !== true && call.texts.get(mention.text) !== mention.text)) return aside("offer");
    if (structureOf(done.words) !== structureOf(a.words)) return aside("structure");
    const spans = done.spans.filter((span) => span.from !== span.to);
    // Each place speaks of what the site still states elsewhere: the live page is right as it is.
    if (spans.length === 0) {
      await transition(draftId, "skipped", BY, { at: a.now, reason: "step_failed:fact_unchanged" });
      return { draftId, outcome: "left:unchanged", cents };
    }
    const world = { ...a.world, now: a.now }, row = { ...a.live.draft, id: draftId, title: done.words.title, grounded_fact: grounded, rule_failures: null };
    const kept = await stale(done.words, row), version = await judge(done.words, kept);
    if (version.why !== undefined) return aside(version.why);
    const { meta: judgedMeta, checked, added } = version, { words } = done;
    await store.patchDraft(draftId, { body_md: words.body, meta: judgedMeta, claim_check: checked.patch.claim_check, rule_failures: checked.patch.rule_failures, hard_rules_passed: added.length === 0, title: words.title });
    if (added.length > 0) return aside(`rules:${added.join(",")}`);
    const { enterReview, publishDueAt } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId, at: a.now, by: BY, ...(ends === undefined ? {} : { until: ends }) });
    if (entry.kind !== "entered") return aside(entry.reason);
    entered = true;
    // The engines' date is the moment the corrected words go out; the planner's stays the live version's.
    const due = await publishDueAt(draftId);
    if (due !== null) await store.patchDraft(draftId, { meta: { ...judgedMeta, correctedAt: due.at.toISOString() } });
    console.log(JSON.stringify({ event: "fact_corrected", siteId: a.siteId, url: a.url, draftId, sets: marker.sets, cents, unsupported: kept }));
    return { draftId, outcome: "corrected", cents, spans };

    async function stale(words: LiveWords, row: DraftRow): Promise<string[]> {
      const pack = readPack(versionMeta), was = readPack(meta);
      return pack === null || was === null ? [] : unsupported(words, await storedBasis({ ...row, meta: versionMeta }, pack, world), [...was.facts.map((fact) => fact.passage), ...(was.worked ?? [])]);
    }

    /** One text of the version under today's battery: the stops it adds to the live page's own. */
    async function judge(words: LiveWords, kept: readonly string[]) {
      const correction: { spans: Span[]; unsupported?: readonly string[]; inherited?: string[] } = { ...marker, spans, ...(kept.length === 0 ? {} : { unsupported: kept }) };
      const own = { ...versionMeta, heading: words.heading, description: words.description, faq: words.faq, correction };
      const checked = await checkStoredAt0({ ...row, meta: own }, words.body, world, a.words.title);
      if (checked.kind !== "checked") return { why: checked.kind === "held" ? "title" : "no_page" };
      // The verdict is on the battery's mended copy, so a span this correction wrote that the mending cut was never judged.
      const texts = (body: string, faq: readonly { question: string; answer: string }[]) => [body, ...faq.flatMap((pair) => [pair.question, pair.answer])].join("\u0000");
      const judged = texts(checked.patch.body_md ?? "", (checked.patch.meta as { faq?: { question: string; answer: string }[] }).faq ?? []), ours = texts(words.body, words.faq);
      if (spans.some((span) => span.to !== "" && !["title", "heading", "description"].includes(span.place) && judged.split(span.to).length < ours.split(span.to).length)) return { why: "repair" };
      // Only a stop the correction adds holds back its true figure; one its live page fails today, on the same facts, is inherited.
      const stops = stoppedBy(checked);
      const liveRun = stops.length === 0 ? null : await checkStoredAt0({ ...a.live.draft, rule_failures: null, meta: { ...meta, ...("pack" in versionMeta ? { pack: versionMeta.pack } : {}) } }, a.words.body, world, a.words.title);
      const inherited = liveRun?.kind === "checked" ? stops.filter((rule) => stoppedBy(liveRun).includes(rule)) : [];
      return { checked, added: stops.filter((rule) => !inherited.includes(rule)), meta: { ...own, checks: (checked.patch.meta as { checks?: unknown }).checks, correction: { ...correction, ...(inherited.length === 0 ? {} : { inherited }) } } };
    }
  }
}
