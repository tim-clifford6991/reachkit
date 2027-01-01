// A fact the business changed on its own site: code finds each page whose newer read lost a sentence an earlier read also
// held (one no two reads stated is a counter, no fact) that states a figure or that a live page of ours cites, and a
// few small calls per site and pass judge what a new buyer is no longer offered as it was: gone, former, or bounded by a date.
// Code keeps an answer only where the newer read states its sentence word for word and a lost sentence its old values.
import { createHash } from "node:crypto";
import { z } from "zod";
import { FACT_CHANGE_CALL, FACT_CHANGE_FRESH_SENTENCES, FACT_CHANGE_STILL_SENTENCES } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { says } from "@/lib/measure/drivers";
import { daysIn, daysNear, withoutDays } from "@/lib/generate/pipeline/dated";
import { addDays, DAY_MS, localDay } from "@/lib/scan/weekly/week";

/** One stored read of one page: its words, and when they were read. */
export type PageRead = { url: string; text: string; at: Date };

/** One changed fact, as one set: what pages state that is no longer true, and the sentence now true. */
export interface FactChange {
  key: string;
  /** `offering`: a product, fact or answer by its own words; `rival`: a claim about a competitor our page may not make. */
  kind: Figure["kind"] | "offering" | "rival";
  /** The currency, the counted noun's stem, or which Settings entry changed. */
  unit: string;
  /** The values or items a page states that the new sentence no longer gives as they were. */
  old: string[];
  was: string;
  /** Empty where nothing replaces it. */
  now: string;
  /** The page it changed on; a path alone is Settings. */
  url: string;
  readAt: string;
  /** The last day a price that ends before the next pass is offered; `now` states it and the price after it. */
  until?: string;
  /** The set that gave the last day of this price, where that day is over: the change is that offer's end, and goes out as any other. */
  offer?: string;
  /** What other pages of the site still state with the old figure, another plan's or an older page's: the call tells which a place means. */
  still?: readonly string[];
  /** Products still offered whose names hold the old one. */
  keeps?: readonly string[];
}

/** A page whose newer read lost a sentence: the lost sentences, the newer read's figure sentences (with its new ones where
 *  a cited sentence went), and each
 *  `kind|unit|value` the older read stated. `ends`: it states a price and a day before the next pass. */
export type ChangedPage = { after: PageRead; gone: { text: string; figures: Figure[] }[]; now: string[]; said: string[]; ends?: boolean };

/** One answer of the call, by the page's number in its input. */
export type Answer = { page: number; kind: Figure["kind"] | "offering"; unit: string; old: readonly string[]; now: string; until?: string };

export const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
export const fold = (text: string): string => squash(text).toLowerCase();
export const hash = (parts: readonly string[]): string => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);

/** A read's sentences, each with the figures it states. */
const sentences = (text: string, language: Language): { text: string; figures: Figure[] }[] =>
  text.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+/)).map(squash).filter((sentence) => sentence !== "").map((sentence) => ({ text: sentence, figures: figuresIn(sentence, language) }));

/** Whether a day falls between a read and the next weekly one. */
const before = (day: string, at: Date): boolean => day >= localDay(at, "UTC") && day <= addDays(localDay(at, "UTC"), 7);

/** `reads` run oldest first. The pages this pass did not read whose last read gives a price and a day that was over a week off then and is not now: no pass has judged it. */
export const unreadEnds = (reads: readonly PageRead[], now: Date, language: Language): string[] =>
  [...new Map(reads.filter((read) => read.text.trim() !== "").map((read) => [read.url.replace(/\/+$/, ""), read])).values()]
    .filter(({ text, at }) => at < now && daysNear(text, at).some((day) => before(day, now) && !before(day, at)) && figuresIn(text, language).some((figure) => figure.kind === "price")).map((read) => read.url);

/** One passage a live page of ours states, with the page of the site it was read on. */
export interface CitedFact {
  passage: string;
  url: string;
}

/** Whether a text still gives a count of the thing with words before its noun: "7 new pages" for "7 pages". */
const stillCounts = (text: string, unit: string, value: string, language: Language): boolean =>
  figuresIn(text, language).some((figure) => figure.kind === "count" && figure.values.includes(value) && (/^\S+((?:\s+\p{L}[\p{L}'’-]*){1,3})/u.exec(text.slice(figure.at))?.[1] ?? "").trim().split(/\s+/).some((word) => figuresIn(`2 ${word}`, language)[0]?.key === unit));

const RATE_RE = /(?<!\p{L})(?:(?:an?|per|each|every|pro|je|jede[nrs]?|im|am|in der|(?:for|in) the|für (?:die|den|das))\s+|\/\s*)(?:(day|tag)|(week|woche)|(month|monat)|(year|jahr))(?!\p{L})|(?<!\p{L})(?:(daily|täglich)|(weekly|wöchentlich)|(monthly|monatlich)|(yearly|annually|jährlich))(?!\p{L})/iu;
/** What a count is given per, up to the next figure: "7 pages a week" is no "100 pages". Empty where it names no period. */
const perOf = (text: string, figure: Figure): string => {
  const found = RATE_RE.exec(/^\D*/.exec(text.slice(figure.at + figure.raw.length))![0])?.slice(1).findIndex((part) => part !== undefined);
  return found === undefined ? "" : String(found % 4);
};

/** What each count of a change's thing with one of `values` is given per in a text: up to a comma or an "and", which may lead to
 *  another thing ("40 seats, open every day"), or as its first words say ("Each week we write 7 pages"). */
const persIn = (text: string, change: Pick<FactChange, "kind" | "unit">, language: Language, values?: readonly string[]): string[] =>
  figuresIn(text, language, true).filter((figure) => figure.kind === change.kind && figure.key === change.unit && (values === undefined || figure.values.some((value) => values.includes(value)))).map((figure) => {
    const lead = /^\W*(\D*)$/u.exec(text.slice(0, figure.at))?.[1] ?? "", first = RATE_RE.exec(lead), end = text.slice(figure.at).search(/,\s|\s(?:and|und)\s/iu);
    return perOf(end < 0 ? text : text.slice(0, figure.at + end), figure) || (first?.index === 0 ? perOf(`${figure.raw} ${first[0]}`, { ...figure, at: 0 }) : "");
  });

/** A price in words ("49 euros a month") is read as a count of its currency, by the noun's stem: "frank" is "Franken". */
const CURRENCY_WORD_RE = /^(?:euros?|dollars?|pounds?|pfund|frank(?:en)?)$/u;

/** Whether texts that state a change's old value may count what it counts: `false` where it is a count they give only per another
 *  period than the new sentence does. Where none names a period, nothing says it is another. */
export function samePeriod(texts: readonly string[], change: FactChange, language: Language): boolean {
  if (change.kind !== "count" || CURRENCY_WORD_RE.test(change.unit)) return true;
  const named = texts.flatMap((text) => persIn(text, change, language, change.old)).filter((per) => per !== ""), now = persIn(change.now, change, language);
  return named.length === 0 || now.length === 0 || named.some((per) => now.includes(per));
}

const address = (url: string): string => url.replace(/\/+$/, "");
const stated = (figures: readonly Figure[]): string[] => figures.flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`));

/** The pages to judge, one an address (its newest read), those that lost a figure first: each that lost a sentence, or states a
 *  price and a day before the next pass. `cited` holds the business's passages our live pages were written from: one whose page no longer states its figure is lost whenever that happened. */
export function changedPages(reads: readonly { before: PageRead; after: PageRead; seen: readonly string[] }[], language: Language, cited: readonly CitedFact[] = []): ChangedPage[] {
  const passages = cited.map((fact) => fold(fact.passage)).filter((passage) => passage !== ""), parts = new Set(cited.flatMap(({ passage }) => sentences(passage, language).map((sentence) => fold(sentence.text))));
  const isCited = (text: string) => parts.has(fold(text)) || passages.some((passage) => fold(text).includes(passage));
  const pages = new Map<string, ChangedPage>(), late = new Set<string>();
  for (const { before: earlier, after, seen } of [...reads].sort((x, y) => x.after.at.getTime() - y.after.at.getTime())) {
    const newer = sentences(after.text, language), kept = new Set(newer.map((sentence) => fold(sentence.text)));
    const older = sentences(earlier.text, language), figures = new Set(newer.flatMap((sentence) => stated(sentence.figures)));
    const lost = older.filter((sentence) => (sentence.figures.length > 0 || isCited(sentence.text)) && !kept.has(fold(sentence.text)) && seen.some((text) => text.includes(fold(sentence.text))));
    const ours = cited.filter((fact) => address(fact.url) === address(after.url)).flatMap((fact) => sentences(fact.passage, language)).filter((sentence) => !kept.has(fold(sentence.text)) && !lost.some((each) => fold(each.text) === fold(sentence.text)) && stated(sentence.figures).some((figure) => !figures.has(figure)));
    const gone = [...lost, ...new Map(ours.map((sentence) => [fold(sentence.text), sentence])).values()], said = [...older, ...ours].flatMap((sentence) => stated(sentence.figures));
    if (lost.length === 0) late.add(after.url);
    else late.delete(after.url);
    const held = new Set(older.map((sentence) => fold(sentence.text))), fresh = gone.every((sentence) => sentence.figures.length > 0) ? [] : newer.filter((sentence) => sentence.figures.length === 0 && !held.has(fold(sentence.text))).slice(0, FACT_CHANGE_FRESH_SENTENCES);
    const ends: boolean = daysNear(after.text, after.at).some((day) => before(day, after.at)) && newer.some((sentence) => sentence.figures.some((figure) => figure.kind === "price"));
    if (gone.length > 0 || ends) pages.set(after.url, { after, gone, now: [...newer.filter((sentence) => sentence.figures.length > 0), ...fresh].map((sentence) => sentence.text), said, ...(ends ? { ends } : {}) });
  }
  const priced = (page: ChangedPage) => Number(page.gone.some((sentence) => sentence.figures.length > 0));
  return [...pages.values()].sort((x, y) => priced(y) - priced(x) || Number(late.has(x.after.url)) - Number(late.has(y.after.url)) || (x.after.url < y.after.url ? -1 : 1));
}

/** A set of a price that ends is keyed on its last day, which tells it from one that has changed. */
export const endingKey = (siteId: string, change: Pick<FactChange, "url" | "unit" | "old" | "until">): string => hash([siteId, change.url, "price", change.unit, change.old.join("/"), change.until ?? ""]);

/** The sets the call's answers make: each kept where the newer read states its sentence, a lost sentence its values, and
 *  the change is one: `now` states a figure of its kind and unit, and each old value is stated nowhere in the newer read,
 *  or stated in `now` beside a value of its unit the older read never stated (a former price), or all stated in `now`
 *  where a lost sentence states a day the newer read does not and `now` another (a moved deadline). A count is replaced
 *  only by one given per the same period, and not where the newer read still gives it in other words. A
 *  price that ends before the next pass is kept where its last day, both prices and each sentence of `now` are on the page. An
 *  offering's old item is worded by a lost sentence and nowhere in the newer read; its `now` may be empty. */
export function factChanges(siteId: string, pages: readonly ChangedPage[], answers: readonly Answer[], language: Language): FactChange[] {
  const sets = new Map<string, FactChange>();
  // The answer's sentences need not be neighbours on the page.
  const states = (page: string, now: string) => sentences(now, language).every((sentence) => fold(page).includes(fold(sentence.text)));
  for (const answer of answers) {
    const page = pages[answer.page];
    if (page !== undefined && answer.until) {
      const { url, text, at } = page.after, { until } = answer, now = squash(answer.now);
      const prices = (words: string) => figuresIn(words, language).filter((figure) => figure.kind === "price" && figure.key === answer.unit);
      const old = [...new Set(prices(text).filter((figure) => answer.old.some((value) => figure.values.includes(value) || figure.raw.replace(/[^\d.,]/g, "") === value.replace(/[^\d.,]/g, ""))).flatMap((figure) => figure.values))].sort();
      const stated = states(text, now) && daysNear(now, at).some((day) => day === until || day === addDays(until, 1));
      if (answer.kind !== "price" || old.length === 0 || !before(until, at) || !stated || !prices(now).some((figure) => !figure.values.some((value) => old.includes(value)))) continue;
      const key = endingKey(siteId, { url, unit: answer.unit, old, until });
      sets.set(key, { key, kind: "price", unit: answer.unit, old, was: prices(text).find((figure) => old.includes(figure.values[0]!))!.raw, now, url, readAt: at.toISOString(), until });
      continue;
    }
    if (page === undefined || !states(page.after.text, answer.now)) continue;
    if (answer.kind === "offering") {
      const old = [...new Set(answer.old.map(squash))].filter((item) => !fold(page.after.text).includes(fold(item)) && page.gone.some((sentence) => says(sentence.text, item))).sort();
      const key = hash([siteId, page.after.url, "offering", "", old.join("/"), hash([page.after.text])]);
      if (old.length > 0) sets.set(key, { key, kind: "offering", unit: "", old, was: page.gone.filter((sentence) => old.some((item) => says(sentence.text, item))).map((sentence) => sentence.text).join(" "), now: squash(answer.now), url: page.after.url, readAt: page.after.at.toISOString() });
      continue;
    }
    if (answer.now.trim() === "") continue;
    const mine = (figure: Figure) => figure.kind === answer.kind && figure.key === answer.unit;
    const was = page.gone.filter((sentence) => sentence.figures.some((figure) => mine(figure) && figure.values.some((value) => answer.old.includes(value))));
    const fresh = figuresIn(answer.now, language).filter(mine).flatMap((figure) => figure.values), stated = new Set(page.now.flatMap((sentence) => figuresIn(sentence, language).filter(mine).flatMap((figure) => figure.values)));
    const replaced = fresh.some((value) => !page.said.includes(`${answer.kind}|${answer.unit}|${value}`));
    const pers = new Set(figuresIn(answer.now, language).filter(mine).map((figure) => perOf(answer.now, figure)));
    const same = (value: string) => answer.kind !== "count" || (was.every((sentence) => sentence.figures.every((figure) => !mine(figure) || !figure.values.includes(value) || pers.has(perOf(sentence.text, figure)))) && (fresh.includes(value) || !page.now.some((sentence) => stillCounts(sentence, answer.unit, value, language))));
    const old = [...new Set(answer.old)].filter((value) => same(value) && was.some((sentence) => sentence.figures.some((figure) => mine(figure) && figure.values.includes(value))) && (!stated.has(value) || (fresh.includes(value) && replaced))).sort();
    // A moved deadline keeps every amount: the set is its lost dated sentences, where `now` bounds them by another day.
    const after = daysIn(page.after.text), dated = old.length > 0 ? [] : was.filter((sentence) => daysIn(sentence.text).some((day) => !after.includes(day)));
    const bound = dated.length > 0 && answer.old.every((value) => fresh.includes(value)) && daysIn(answer.now).some((day) => !dated.some((sentence) => daysIn(sentence.text).includes(day)));
    const values = bound ? [...new Set(answer.old)].filter((value) => was.some((sentence) => sentence.figures.some((figure) => mine(figure) && figure.values.includes(value)))).sort() : old;
    if (fresh.length === 0 || values.length === 0) continue;
    const key = hash([siteId, page.after.url, answer.kind, answer.unit, values.join("/"), hash([page.after.text])]);
    sets.set(key, { key, kind: answer.kind, unit: answer.unit, old: values, was: (bound ? dated : was).map((sentence) => sentence.text).join(" "), now: squash(answer.now), url: page.after.url, readAt: page.after.at.toISOString() });
  }
  return [...sets.values()];
}

const SCHEMA = z.strictObject({ changes: z.array(z.strictObject({ page: z.number().int(), kind: z.enum(["price", "count", "offering"]), unit: z.string(), old: z.array(z.string()), now: z.string(), until: z.string().optional() })) });

const TASK =
  "Each of `pages` is a page of this business's own site: `gone` are sentences an earlier read of it held and its newest read no longer does, each with the figures read in it, and `now` the newest read's figure sentences and new sentences. " +
  "Give `changes`: each figure of a `gone` sentence that a new buyer is no longer offered as it was, because the newest read no longer states it, states it only as a former value (was, instead of, struck through), or bounds it by an end date beside another value. " +
  "Give its page, kind and unit and its old values exactly as listed in `figures`, and as `now` the sentence or sentences of `now` that state what a new buyer gets instead, copied word for word. " +
  "Give also each product, service or offer a `gone` sentence names that the newest read no longer offers, as kind `offering`: `unit` empty, `old` its name exactly as that sentence words it, and `now` the sentence of `now` that offers it under a new name or terms, copied word for word, or empty where nothing replaces it. " +
  "Give also each price of `now` a new buyer is offered only up to a day in the week after the page's `read` date, with the price that follows it: kind `price`, `unit` its currency sign, `old` the ending price's number, `until` the last day it is offered as YYYY-MM-DD, and `now` the sentences of `now` that state that day and the price after it, copied word for word. `until` is left out of every other change. " +
  "A figure added beside unchanged ones, the same figures reworded, and a sentence only reworded, shortened or moved are no change. Give none where none changed.";

const sizeOf = (page: ChangedPage): number => JSON.stringify([page.gone.map((s) => s.text), page.now]).length;

/** The pages' changes, the addresses judged, and those asked with no whole answer. The page asked longest ago goes first, a settled one
 *  last. Each call is asked while `mayBuy` allows; an answer once bought is served at 0¢ while the page keeps its words, so a page of
 *  more parts than one pass buys is finished by a later one. */
export async function askedChanges(c: CostContext, a: { siteId: string; pages: readonly ChangedPage[]; last: Judged | null; settled: ReadonlySet<string>; locale: Locale; mayBuy: () => boolean }): Promise<{ changes: FactChange[]; judged: string[]; failed: string[] }> {
  const { llm } = await import("@/lib/llm"), purse: CostContext = { ...c, recordFetch: (call) => c.recordFetch({ ...call, mayBuy: a.mayBuy }) };
  const changes = new Map<string, FactChange>(), calls: ChangedPage[][] = [], missed = new Set<string>(), tried = new Set<string>();
  const held = (page: ChangedPage) => a.last?.left[page.after.url], asked = (page: ChangedPage) => Date.parse(held(page)?.asked ?? held(page)?.to ?? a.last?.at ?? "");
  const queue = [...a.pages].sort((x, y) => Number(a.settled.has(x.after.url)) - Number(a.settled.has(y.after.url)) || asked(x) - asked(y) || Number(held(x)?.asked !== undefined) - Number(held(y)?.asked !== undefined));
  let chars = 0, lost = 0;
  for (const page of queue) for (let from = 0; from === 0 || from < page.gone.length; from += FACT_CHANGE_CALL.part) {
    const part = { ...page, gone: page.gone.slice(from, from + FACT_CHANGE_CALL.part), ends: from === 0 && page.ends === true }, size = sizeOf(part);
    if (size > FACT_CHANGE_CALL.longest) {
      missed.add(page.after.url);
      break;
    }
    const beside = calls.at(-1)?.[0]?.after.url;
    // A settled page never joins a waiting one: its call stays the one already answered, at 0¢.
    if (beside === undefined || a.settled.has(beside) !== a.settled.has(page.after.url) || chars + size > FACT_CHANGE_CALL.chars || lost + part.gone.length > FACT_CHANGE_CALL.lost) {
      calls.push([]);
      [chars, lost] = [0, 0];
    }
    [chars, lost] = [chars + size, lost + part.gone.length];
    calls.at(-1)!.push(part);
  }
  // One at a time, so each reservation is settled before the next. A call cut off or out of time is asked again as halves, so one page is found out.
  for (const call of calls) {
    const tries = [call];
    for (const batch of tries) {
      const pages = batch.map((page, n) => ({ page: n, ...(page.ends ? { read: localDay(page.after.at, "UTC") } : {}), gone: page.gone.map((s) => ({ sentence: s.text, figures: s.figures.map((f) => ({ kind: f.kind, unit: f.key, values: f.values })) })), now: page.now }));
      const answer = await llm(purse, { site: "generate.fact_change", tier: "haiku", schema: SCHEMA, locale: a.locale, input: { task: TASK, pages } }), half = Math.ceil(batch.length / 2);
      if (answer.kind !== "unmeasured" || answer.reason !== "not_attempted") for (const { after } of batch) tried.add(after.url);
      if (answer.kind !== "unmeasured") for (const change of factChanges(a.siteId, batch, answer.value.changes, a.locale.language)) changes.set(change.key, change);
      else if ((answer.because === "cut_off" || answer.because === "timeout") && batch.length > 1) tries.push(batch.slice(0, half), batch.slice(half));
      else for (const { after } of batch) missed.add(after.url);
    }
  }
  return { changes: [...changes.values()], judged: queue.map((page) => page.after.url).filter((url) => !missed.has(url)), failed: [...missed].filter((url) => tried.has(url)) };
}

/** How far a pass judged: every read up to `at`, but a page in `left` only those up to its `to`; `asked`, when its last call failed. */
export interface Judged {
  at: string;
  left: Record<string, { to: string; asked?: string }>;
}

/** One page's reads as they are compared; `settled`: its newest words are those last judged. */
export type Compared = { before: PageRead; after: PageRead; seen: string[]; settled: boolean };

/** Each page's newest read beside its last judged read whose words differ, with the words of the reads before that; a page whose words
 *  never differed is its own earlier read, and an empty one shows nothing. */
export function lastTwoReads(reads: readonly (PageRead & { rendered?: true })[], last: Judged | null = null): Compared[] {
  const byPage = new Map<string, PageRead[]>();
  const of = (read: PageRead & { rendered?: true }) => `${read.rendered === true ? "r" : "o"}|${read.url}`;
  for (const read of reads.filter((one) => one.text.trim() !== "")) byPage.set(of(read), [...(byPage.get(of(read)) ?? []), read]);
  const out: Compared[] = [];
  for (const held of byPage.values()) {
    const sorted = [...held].sort((x, y) => x.at.getTime() - y.at.getTime()), after = sorted.at(-1)!, until = last === null ? Infinity : Date.parse(last.left[after.url]?.to ?? last.at);
    const judged = last === null || last.left[after.url] !== undefined ? undefined : sorted.filter((read) => read.at.getTime() <= until).at(-1);
    let at = sorted.length - 2;
    while (at >= 0 && (sorted[at]!.at.getTime() > until || fold(sorted[at]!.text) === fold(after.text))) at--;
    out.push({ before: sorted[Math.max(at, 0)]!, after, seen: sorted.slice(0, Math.max(at, 0)).map((read) => fold(read.text)), settled: judged !== undefined && fold(judged.text) === fold(after.text) });
  }
  return out;
}

/** The sentences other pages of the site, as last read, state a changed figure's old value in. */
export function stillStated(change: FactChange, newest: readonly PageRead[], language: Language): string[] {
  if (change.kind !== "price" && change.kind !== "count") return [];
  const old = new Set(change.old.map((value) => `${change.kind}|${change.unit}|${value}`));
  return [...new Set(newest.filter((read) => address(read.url) !== address(change.url)).flatMap((read) => sentences(read.text, language)).filter((sentence) => stated(sentence.figures).some((figure) => old.has(figure))).map((sentence) => sentence.text))].slice(0, FACT_CHANGE_STILL_SENTENCES);
}

/** Whether a page read as a price's last day passes still sells at it under another end or none: a sentence that gave
 *  the price, or the next one from a day, stands but for that day. One still giving that day is a page not yet renewed, and the price has ended. */
export function movedOn(change: Pick<FactChange, "old" | "now"> & { until: string }, text: string, at: Date, language: Language): boolean {
  if (daysNear(text, at).some((day) => day === change.until || day === addDays(change.until, 1))) return false;
  const page = fold(withoutDays(text));
  return sentences(change.now, language).some((sentence) => sentence.figures.some((figure) => figure.kind === "price" && (withoutDays(sentence.text) !== sentence.text || figure.values.some((value) => change.old.includes(value)))) && page.includes(fold(withoutDays(sentence.text))));
}

/** The prices of a change's own unit that its new sentence gives beside the old ones, "€79 or €790" too: what follows. */
const following = (change: FactChange, language: Language): string[] =>
  figuresIn(change.now, language, true).filter((figure) => figure.kind === "price" && figure.key === change.unit).flatMap((figure) => figure.values).filter((value) => !change.old.includes(value));

/** Whether two changes tell of one offer, however many of its prices each was read with: same unit, an old price in common, and a next one, where `one` names any. */
export function sameOffer(one: FactChange, change: FactChange, language: Language): boolean {
  const next = following(one, language);
  return one.unit === change.unit && one.old.some((value) => change.old.includes(value)) && (next.length === 0 || following(change, language).some((value) => next.includes(value)));
}

/** The changes with each offer once, however many pages give its last day: the same offer, old prices and day.
 *  One naming the next price is kept before one naming none, then the first address, so every round keeps the same set. */
export function oneAnOffer(changes: readonly FactChange[], language: Language): FactChange[] {
  const unnamed = (change: FactChange) => Number(following(change, language).length === 0), kept: FactChange[] = [];
  const dated = changes.filter((change) => change.until !== undefined).sort((x, y) => unnamed(x) - unnamed(y) || (x.url < y.url ? -1 : 1));
  for (const change of dated) if (!kept.some((one) => one.until === change.until && one.old.join("/") === change.old.join("/") && sameOffer(change, one, language))) kept.push(change);
  return changes.filter((change) => change.until === undefined || kept.includes(change));
}

/** An undated change of a price whose last day any page of the site gave, once that day is over, is that offer's end where the price that
 *  follows is the same. One its own page sold since under another end, or none, is a new change. */
export function asEndedOffer(change: FactChange, dated: readonly (FactChange & { until: string })[], reads: readonly PageRead[], now: Date, language: Language): FactChange {
  if (change.kind !== "price" || change.until !== undefined) return change;
  const offer = dated.filter((one) => one.until < localDay(now, "UTC") && sameOffer(one, change, language)).sort((x, y) => (x.until < y.until ? 1 : -1))[0];
  if (offer === undefined) return change;
  const extended = figuresIn(change.now, language).some((figure) => figure.values.some((value) => offer.old.includes(value))) && daysNear(change.now, now).some((day) => day > addDays(offer.until, 1));
  return extended || reads.some((read) => address(read.url) === address(offer.url) && localDay(read.at, "UTC") > offer.until && movedOn(offer, read.text, read.at, language)) ? change : { ...change, until: offer.until, offer: offer.key };
}

/** Whether another page of the site, read in the same pass, still states an offering one page dropped. */
export const stillOffered = (change: FactChange, reads: readonly PageRead[]): boolean =>
  change.kind === "offering" && reads.some((read) => Math.abs(read.at.getTime() - Date.parse(change.readAt)) < DAY_MS && change.old.some((item) => fold(read.text).includes(fold(item))));
