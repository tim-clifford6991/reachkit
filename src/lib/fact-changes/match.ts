// Where a live page states a changed figure as the business's own, and how each place is corrected: a swap where the
// place gives that one figure and the new sentence one of the same kind and unit, a dropped sentence where it computes
// or compares with it, and otherwise the words the one small call rewrites. A place that names a rival and not the
// business states the rival's figure and is never touched. Pure: no I/O, no clock, no model call.
import type { Language } from "@/lib/locale/locales";
import { figuresIn } from "@/lib/market/prompts/misstated";
import { namesSite, says } from "@/lib/measure/drivers";
import { sentencesOf } from "@/lib/generate/rules/text";
import type { FactChange } from "./detect";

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
  fix: { swap: string } | "drop" | "call";
}

export interface Whose {
  name: string | null;
  domain: string;
  rivals: readonly string[];
}

const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE = /^[ \t|:-]+$/;

/** Whether a place is the business's: it names no rival, or names the business beside one. */
function rivalOnly(text: string, whose: Whose): boolean {
  return whose.rivals.some((rival) => says(text, rival)) && !namesSite(text, whose.name, whose.domain);
}

/** How one place stating `change`'s old figure is corrected, or `null` where it is not a mention. */
export function mentionIn(text: string, place: Place, change: FactChange, whose: Whose, language: Language): Mention | null {
  const mine = (figure: { kind: string; key: string }) => figure.kind === change.kind && figure.key === change.unit;
  const stated = figuresIn(text, language, true).filter(mine);
  if (!stated.some((figure) => figure.values.some((value) => change.old.includes(value)))) return null;
  const fresh = figuresIn(change.now, language).filter(mine);
  const own = new Set(stated.flatMap((figure) => figure.values));
  if (fresh.length > 0 && fresh.every((figure) => figure.values.some((value) => own.has(value)))) return null;
  if (rivalOnly(text, whose)) return null;
  // It computes or compares with the figure where it names a rival, gives a share, or states another price, or another
  // count of the same thing.
  const compares = whose.rivals.some((rival) => says(text, rival)) || /%/.test(text) || figuresIn(text, language, true).filter((figure) => figure.kind === change.kind && (change.kind === "price" || figure.key === change.unit)).length > 1;
  const swap = !compares && stated.length === 1 && new Set(fresh.flatMap((figure) => figure.values)).size === 1;
  const fix = swap ? { swap: text.replace(stated[0]!.raw, fresh[0]!.raw) } : compares && (place === "body" || place === "answer") ? "drop" : "call";
  return { place, text, set: change.key, fix };
}

/** The body's sentences and its table cells, each with its place. A table row or column naming only a rival is the rival's. */
function bodyPlaces(markdown: string, whose: Whose): { place: Place; text: string }[] {
  const lines = markdown.split("\n");
  const prose = lines.map((line) => (TABLE_ROW.test(line) ? "" : line)).join("\n");
  const out: { place: Place; text: string }[] = sentencesOf(prose).map((sentence) => ({ place: "body", text: sentence.raw }));
  let header: string[] | null = null;
  lines.forEach((line, n) => {
    if (!TABLE_ROW.test(line)) return void (header = null);
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    if (TABLE_RULE.test(line)) return;
    if (header === null && TABLE_RULE.test(lines[n + 1] ?? "")) return void (header = cells);
    cells.forEach((cell, at) => {
      const column = header?.[at] ?? "";
      if (!(rivalOnly(cells[0] ?? "", whose) || rivalOnly(column, whose))) out.push({ place: "cell", text: cell });
    });
  });
  return out;
}

/** Every mention of every set on one live version. */
export function mentionsOn(words: LiveWords, changes: readonly FactChange[], whose: Whose, language: Language): Mention[] {
  const places: { place: Place; text: string }[] = [
    { place: "title", text: words.title },
    ...(words.heading === null ? [] : [{ place: "heading" as const, text: words.heading }]),
    ...(words.description === null ? [] : [{ place: "description" as const, text: words.description }]),
    ...words.faq.flatMap((pair) => [{ place: "question" as const, text: pair.question }, ...sentencesOf(pair.answer).map((sentence) => ({ place: "answer" as const, text: sentence.raw }))]),
    ...bodyPlaces(words.body, whose),
  ];
  const out: Mention[] = [];
  for (const { place, text } of places) {
    // One place is corrected once: a swap fixes one set, so a place two sets name is dropped or rewritten whole.
    const found = changes.map((change) => mentionIn(text, place, change, whose, language)).filter((mention) => mention !== null);
    const mention = found.length < 2 ? found[0] : { ...found[0]!, fix: found.some((each) => each.fix === "drop") ? ("drop" as const) : ("call" as const) };
    if (mention !== undefined && !out.some((held) => held.place === place && held.text === text)) out.push(mention);
  }
  return out;
}
