// Where a live page states a changed figure or names a changed offering as the business's own, and how each place is
// corrected: a swap where the place gives that one figure and the new sentence one of the same kind and unit, or is the old
// passage word for word, and otherwise the words the one small call rewrites; nothing is ever removed. A place that names a rival and not the
// business states the rival's figure and is never touched. Pure: no I/O, no clock, no model call.
import type { Language } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import { namesSite, says } from "@/lib/measure/drivers";
import { daysIn } from "@/lib/generate/pipeline/dated";
import { resummed, summedIn } from "@/lib/generate/pipeline/sums";
import { renderOf, sentencesOf, splitSentences } from "@/lib/generate/rules/text";
import { addDays } from "@/lib/scan/weekly/week";
import { fold, squash, type FactChange } from "./detect";

/** A live version's words, each place a figure may stand. */
export interface LiveWords {
  title: string;
  heading: string | null;
  description: string | null;
  faq: readonly { question: string; answer: string }[];
  body: string;
}

export type Place = "title" | "heading" | "description" | "question" | "answer" | "body" | "cell";

/** One place stating an old figure: `text` is its Markdown as it stands, `fix` what corrects it at 0¢, if anything. */
export interface Mention {
  place: Place;
  text: string;
  set: string;
  fix: { swap: string } | "call";
  /** The yearly sums the page's table ran again, old to new, which the call's words may still hold. */
  sums?: readonly (readonly [string, string])[];
  /** The table row a cell stands in, which says what its figure is of. */
  row?: string;
}

export interface Whose {
  name: string | null;
  domain: string;
  rivals: readonly string[];
}

export const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE = /^[ \t|:-]+$/;
/** A list item's mark stays the page's, never part of what is rewritten. */
const ITEM_MARK = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** Whether a place is the business's: it names no rival, or names the business beside one. */
function rivalOnly(text: string, whose: Whose): boolean {
  return whose.rivals.some((rival) => says(text, rival)) && !namesSite(text, whose.name, whose.domain);
}

/** Whether a text names an offering's old words: any sentence of them its new words no longer contain. */
export function namesOld(text: string, change: FactChange): boolean {
  const plain = (change.keeps ?? []).reduce((left, keep) => left.split(fold(keep)).join(" "), fold(renderOf(text)));
  return change.old.some((old) => splitSentences(squash(old)).some((part) => !fold(change.now).includes(fold(part)) && says(plain, part)));
}

/** Whether a text gives the last day of a price, or the day after: it stays true once that day has passed. */
const datesEnd = (text: string, until: string): boolean => daysIn(text).some((day) => day === until || day === addDays(until, 1));

/** Whether a text gives a price that is ending, or the one after it, and not the day it ends with its year: true only until that day, or only after it. */
export function undatedPrice(text: string, change: FactChange, language: Language): boolean {
  const values = (words: string) => figuresIn(words, language, true).filter((figure) => figure.kind === change.kind && figure.key === change.unit).flatMap((figure) => figure.values);
  return change.until !== undefined && !datesEnd(text, change.until) && values(text).some((value) => [...change.old, ...values(change.now)].includes(value));
}

/** The figures a change brings: of a price that ends, those of its sentence that follow it. */
export const freshOf = (change: FactChange, language: Language) =>
  figuresIn(change.now, language).filter((figure) => figure.kind === change.kind && figure.key === change.unit && !(change.until !== undefined && figure.values.some((value) => change.old.includes(value))));

/** How one place stating `change`'s old figure or item is corrected, or `null` where it is not a mention. */
export function mentionIn(text: string, place: Place, change: FactChange, whose: Whose, language: Language): Mention | null {
  if (change.kind === "offering") {
    if (!namesOld(text, change) || rivalOnly(text, whose)) return null;
    const whole = change.now !== "" && change.old.some((old) => squash(text) === squash(old));
    return { place, text, set: change.key, fix: whole ? { swap: squash(change.now) } : "call" };
  }
  const mine = (figure: { kind: string; key: string }) => figure.kind === change.kind && figure.key === change.unit;
  const stated = figuresIn(text, language, true).filter(mine);
  if (!stated.some((figure) => figure.values.some((value) => change.old.includes(value)))) return null;
  if (change.until !== undefined && datesEnd(text, change.until)) return null;
  const fresh = freshOf(change, language);
  const own = new Set(stated.flatMap((figure) => figure.values));
  // A moved deadline: only a place stating the old bound (that day, or the day either side of it) is rewritten, never swapped.
  const ended = daysIn(change.was).filter((day) => !daysIn(change.now).includes(day));
  if (ended.length > 0 && change.old.every((value) => fresh.some((figure) => figure.values.includes(value)))) {
    const near = ended.flatMap((day) => [-1, 0, 1].map((step) => addDays(day, step)));
    return daysIn(text).some((day) => near.includes(day)) && !rivalOnly(text, whose) ? { place, text, set: change.key, fix: "call" } : null;
  }
  // A place that told of the change before it came still gives the old price beside a day now past.
  const told = daysIn(text).some((day) => day < change.readAt.slice(0, 10));
  if (!told && change.until === undefined && fresh.length > 0 && fresh.every((figure) => figure.values.some((value) => own.has(value)))) return null;
  if (rivalOnly(text, whose)) return null;
  // A sum the page's table states over the old price is run again over the new one in code; the call may state no sum.
  const over = place === "cell" && (change.still ?? []).length === 0 && fresh.length === 1 ? summedIn(text)?.over : undefined;
  const again = over !== undefined && figuresIn(over, language, true).some((figure) => mine(figure) && figure.values.some((value) => change.old.includes(value))) ? resummed(text, fresh[0]!.raw, language) : null;
  if (again !== null) return { place, text, set: change.key, fix: { swap: again } };
  // It computes or compares with the figure where it names a rival, gives a share, or states another price, or another
  // count of the same thing.
  const compares = whose.rivals.some((rival) => says(text, rival)) || /%/.test(text) || figuresIn(text, language, true).filter((figure) => figure.kind === change.kind && (change.kind === "price" || figure.key === change.unit)).length > 1;
  const swap = !compares && (change.still ?? []).length === 0 && stated.length === 1 && new Set(fresh.flatMap((figure) => figure.values)).size === 1;
  const fix = swap ? { swap: text.replace(stated[0]!.raw, fresh[0]!.raw) } : ("call" as const);
  return { place, text, set: change.key, fix };
}

/** The body's sentences and its table cells, each with its place. A table row or column naming only a rival is the rival's. */
function bodyPlaces(markdown: string, whose: Whose): { place: Place; text: string; row?: string }[] {
  const lines = markdown.split("\n");
  const prose = lines.map((line) => (TABLE_ROW.test(line) ? "" : line)).join("\n");
  const out: { place: Place; text: string; row?: string }[] = sentencesOf(prose).map((sentence) => ({ place: "body", text: sentence.raw.replace(ITEM_MARK, "") }));
  let header: string[] | null = null;
  lines.forEach((line, n) => {
    if (!TABLE_ROW.test(line)) return void (header = null);
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    if (TABLE_RULE.test(line)) return;
    if (header === null && TABLE_RULE.test(lines[n + 1] ?? "")) return void (header = cells);
    cells.forEach((cell, at) => {
      const column = header?.[at] ?? "";
      if (!(rivalOnly(cells[0] ?? "", whose) || rivalOnly(column, whose))) out.push({ place: "cell", text: cell, row: line.trim() });
    });
  });
  return out;
}

/** A text with each sum run again in place of the old one. */
export const withSums = (text: string, sums: readonly (readonly [string, string])[]): string =>
  sums.reduce((said, [from, to]) => said.split(new RegExp(`(?<![\\d.,])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d|[.,]\\d)`, "u")).join(to), text);

/** Every mention of every set on one live version, and each sentence of the business's own repeating a yearly sum its table ran again. */
export function mentionsOn(words: LiveWords, changes: readonly FactChange[], whose: Whose, language: Language): Mention[] {
  const places: { place: Place; text: string; row?: string }[] = [
    { place: "title", text: words.title },
    ...(words.heading === null ? [] : [{ place: "heading" as const, text: words.heading }]),
    ...(words.description === null ? [] : [{ place: "description" as const, text: words.description }]),
    ...words.faq.flatMap((pair) => [{ place: "question" as const, text: pair.question }, ...sentencesOf(pair.answer).map((sentence) => ({ place: "answer" as const, text: sentence.raw }))]),
    ...bodyPlaces(words.body, whose),
  ];
  const out: Mention[] = [];
  for (const { place, text, row } of places) {
    // One place is corrected once: a swap fixes one set, so a place two sets name is rewritten whole.
    const found = changes.map((change) => mentionIn(text, place, change, whose, language)).filter((mention) => mention !== null);
    const mention = found.length < 2 ? found[0] : { ...found[0]!, fix: "call" as const };
    if (mention !== undefined && !out.some((held) => held.place === place && held.text === text)) out.push({ ...mention, ...(row === undefined ? {} : { row }) });
  }
  const sums = out.flatMap(({ text, fix }) => (typeof fix === "object" && / × /.test(text) ? [[summedIn(text)?.is, summedIn(fix.swap)?.is] as const] : [])).filter((pair): pair is readonly [string, string] => pair[0] !== undefined && pair[1] !== undefined);
  for (const { place, text } of sums.length === 0 ? [] : places) {
    const swap = withSums(text, sums), held = out.find((mention) => mention.place === place && mention.text === text);
    if (swap === text || rivalOnly(text, whose) || (typeof held?.fix === "object" && summedIn(text) !== null)) continue;
    if (held === undefined) out.push({ place, text, set: out.find((mention) => summedIn(mention.text) !== null)!.set, fix: { swap } });
    else if (typeof held.fix === "object") held.fix = { swap: withSums(held.fix.swap, sums) };
    else held.sums = sums;
  }
  return out;
}
