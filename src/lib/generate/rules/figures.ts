// SPEC §7: the numerals a sentence states, and the floor below which a numeral is not a figure. A number the product
// measured that no source states is stopped by `traceable_numerals` (`./brief.ts`), never by matching the report's counts.
import { REGISTER_FLOOR } from "@/lib/config/constants";

// SPEC §7: the site's own measurements are stated only on a research page. A measurement is a pair
// — "4 of the 12", "18 out of 100", "18/100", "4 von 12" — or a score ("a Visibility Score of 18"),
// and it is matched as that shape, never as a bare number: a register of every number the report
// holds read "24-hour" as a leak.
const PAIR_RE = /(?<![\p{L}\d.,])(\d[\d,]*)\s*(?:\/|out of|of(?: the)?|von(?: den)?)\s*(\d[\d,]*)(?![\d])/giu;
const SCORE_RE = /\bscore\p{L}*\s+(?:of\s+|von\s+)?(\d+)(?![\d])/giu;

const whole = (raw: string): string => String(Number(raw.replace(/,/g, "")));

/** The measurements a text states, each as `count/total`. A score is out of
 *  100. */
export function measurementsIn(text: string): Array<{ raw: string; key: string }> {
  const out: Array<{ raw: string; key: string }> = [];
  for (const match of text.matchAll(PAIR_RE)) out.push({ raw: match[0], key: `${whole(match[1]!)}/${whole(match[2]!)}` });
  for (const match of text.matchAll(SCORE_RE)) out.push({ raw: match[0], key: `${whole(match[1]!)}/100` });
  return out;
}

/** The first of `own` — measurements read off the site's report — that a
 *  sentence states, or `null`. */
export function ownMeasurementIn(sentence: string, own: ReadonlySet<string>): string | null {
  if (own.size === 0) return null;
  return measurementsIn(sentence).find((each) => own.has(each.key))?.raw ?? null;
}

// A figure read the way its page's language writes it. "$1,597", "1597" and "1.597 €" are one
// number; so are "5" and "five". The separators are `Intl`'s for the language, and a figure whose
// separators each stand before three digits is also read with them as grouping — a page in one
// language quoting a price in another's format.
// A currency's code joined to its amount is no name: "SEK199" states 199, "B2B" states nothing.
const CODES = [...(Intl.supportedValuesOf?.("currency") ?? ["USD", "EUR", "GBP"]), "Rs", "kr"].join("|");
const FIGURE_RE = new RegExp(`(?:(?<![\\p{L}\\d.,])|(?<=(?<![\\p{L}\\d])(?:${CODES})))\\d+(?:[.,\\u00a0\\u202f]\\d+)*`, "gu");
const CODE_BEFORE_RE = new RegExp(`(?<![\\p{L}\\d])(${CODES})\\s?$`, "u"), CODE_AFTER_RE = new RegExp(`^\\s?(${CODES})(?![\\p{L}])`, "u");

function separatorsOf(language: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(language).formatToParts(12345.6);
  return {
    group: parts.find((part) => part.type === "group")?.value ?? ",",
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
  };
}

const valueKey = (value: number): string => String(Math.round(value * 100) / 100);

/** Cents: one or two digits after the last separator are a decimal in every language, so "49,90 €" on a German website is 49.90 under English pages too. */
const CENTS_RE = /^(\d+|\d{1,3}(?:[.\u00a0\u202f]\d{3})+(?=,)|\d{1,3}(?:[,\u00a0\u202f]\d{3})+(?=\.))[.,](\d{1,2})$/;

/** Every value one written figure may be read as, in that language. */
function readingsOf(raw: string, language: string): string[] {
  const cents = CENTS_RE.exec(raw);
  if (cents !== null) return [valueKey(Number(`${cents[1]!.replace(/\D/g, "")}.${cents[2]!}`))];
  const { group, decimal } = separatorsOf(language);
  // A thin or no-break space groups digits in every language.
  const local = Number(raw.replace(/[\u00a0\u202f]/g, "").split(group).join("").replace(decimal, "."));
  const grouped = /^\d{1,3}(?:[.,\u00a0\u202f]\d{3})+$/.test(raw) ? Number(raw.replace(/[^\d]/g, "")) : null;
  return [...new Set([local, grouped].filter((value): value is number => value !== null && Number.isFinite(value)).map(valueKey))];
}

/** The figures a text states, each as written and with every value it may
 *  be read as. */
export function figuresOf(text: string, language: string = "en"): Array<{ raw: string; at: number; values: string[] }> {
  return [...text.matchAll(FIGURE_RE)].map((match) => {
    const raw = match[0].trim(), values = readingsOf(raw, language);
    // "75K" is also read as 75,000.
    const thousands = /^k(?![\p{L}\d])/iu.test(text.slice(match.index + match[0].length));
    return { raw, at: match.index, values: thousands ? [...values, ...values.map((value) => valueKey(Number(value) * 1000))] : values };
  });
}

const dates = new Map<string, { after: RegExp; before: RegExp }>();
/** A day beside one of the language's month names, long or short, after it or before it: a date. */
function dateRe(language: string): { after: RegExp; before: RegExp } {
  const held = dates.get(language);
  if (held !== undefined) return held;
  const names = (["long", "short"] as const).flatMap((month) => Array.from({ length: 12 }, (_, at) => new Intl.DateTimeFormat(language, { month, timeZone: "UTC" }).format(new Date(Date.UTC(2026, at, 15))).replace(/\.$/, "")));
  const month = `(?:${[...new Set(names)].join("|")})`;
  const made = { after: new RegExp(`^\\.?\\s+${month}(?![\\p{L}])`, "iu"), before: new RegExp(`(?<![\\p{L}])${month}\\.?\\s+$`, "iu") };
  dates.set(language, made);
  return made;
}

/** Whether a reader takes a figure as stated: at or above the floor — below it a numeral counts steps or items — or
 *  a price or a share at any size ("£9", "5%"). A day of a date ("22 November", "November 22") is no figure, as a
 *  year is none. */
export function isStatedFigure(text: string, figure: { raw: string; at: number; values: readonly string[] }, language: string = "en", floor: number = REGISTER_FLOOR): boolean {
  const before = text.slice(0, figure.at), after = text.slice(figure.at + figure.raw.length);
  const date = dateRe(language);
  if (/^\d{1,2}$/.test(figure.raw) && (date.after.test(after) || date.before.test(before))) return false;
  if (figure.values.some((value) => Number(value) >= floor)) return true;
  return isPriceOrShare(before, after);
}

/** One name for each way a currency or a share is written. */
const UNIT: Readonly<Record<string, string>> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", EURO: "EUR", EUROS: "EUR", PERCENT: "%", PROZENT: "%" };
/** The currency, or "%", a figure stands beside; `null` where it is no price or share. */
function unitBeside(before: string, after: string): string | null {
  const said = /([$€£¥])\s*$/u.exec(before)?.[1] ?? CODE_BEFORE_RE.exec(before)?.[1] ?? /^\s*([%€$£¥]|(?:usd|eur|euros?|gbp|percent|prozent)(?![\p{L}]))/iu.exec(after)?.[1] ?? CODE_AFTER_RE.exec(after)?.[1];
  return said === undefined ? null : (UNIT[said.toUpperCase()] ?? said.toUpperCase());
}
const isPriceOrShare = (before: string, after: string): boolean => unitBeside(before, after) !== null;

/** A year is not a number for the figure rules (SPEC §7). */
export function isYear(raw: string): boolean {
  return /^(?:19|20)\d{2}$/.test(raw);
}

/** The figures a text states: the one definition `traceable_numerals` and `rival_claim` read. A bare year is none; a price that reads as one is.
 *  `floor` is 0 beside a rival's name, where a small count is a claim. */
export function statedFigures(text: string, language: string = "en", floor: number = REGISTER_FLOOR): ReturnType<typeof figuresOf> {
  return figuresOf(text, language).filter((figure) => isStatedFigure(text, figure, language, floor) && (!isYear(figure.raw) || isPriceOrShare(text.slice(0, figure.at), text.slice(figure.at + figure.raw.length))));
}

/** Each price a passage states, less each percentage off it states beside it ("£10 a bag, 20% off" settles £8). */
export function pricesAfterSaving(text: string, language: string = "en"): string[] {
  const figures = figuresOf(text, language).map((figure) => ({ ...figure, share: /^\s*%/.test(text.slice(figure.at + figure.raw.length)), priced: isPriceOrShare(text.slice(0, figure.at), text.slice(figure.at + figure.raw.length)) }));
  const shares = figures.filter((figure) => figure.share && Number(figure.values[0]) < 100);
  return figures.filter((figure) => figure.priced && !figure.share).flatMap((price) => shares.map((share) => `${price.raw} less ${share.raw}% is ${valueKey(Number(price.values[0]) * (1 - Number(share.values[0]) / 100))}`));
}

/** What `acceptedValues` marks a clock's number with. */
const CLOCK = "clock ";

/** The values a source's figures give a page. A clock's number is marked, so "09:00–17:00" never backs "$17"; an
 *  afternoon hour is also read on a twelve-hour clock. */
export function acceptedValues(text: string, language: string = "en"): string[] {
  return figuresOf(text, language).flatMap(({ raw, at, values }) => {
    const hour = /^\d{1,2}$/.test(raw) && /^:\d\d(?!\d)/.test(text.slice(at + raw.length));
    if (!hour && !(/^\d\d$/.test(raw) && /(?<!\d)\d{1,2}:$/.test(text.slice(0, at)))) return values;
    return [...values, ...(hour ? [String(Number(raw) % 12 || 12)] : [])].map((value) => `${CLOCK}${value}`);
  });
}

/** A page's markup can split a price into spans, read back as "$ 117 . 33". */
const joined = (text: string): string => text.replace(/(\d) ([.,]) (?=\d)/g, "$1$2");

/** Every value the figures of these texts may be read as: in the page's language and, since a source may write its
 *  prices another way ("49.90 €" on a German page), in English. */
export function valuesIn(texts: readonly string[], language: string): Set<string> {
  return new Set(texts.map(joined).flatMap((text) => [...new Set([language, "en"])].flatMap((each) => acceptedValues(text, each))));
}

/** What backs a figure a text states, as values to accept in turn; none where nothing does. A clock's number backs any
 *  figure but a price or a share, and stays marked. */
export function backedBy(text: string, figure: { raw: string; at: number; values: readonly string[] }, accepted: ReadonlySet<string>): string[] {
  if (figure.values.some((value) => accepted.has(value))) return [...figure.values];
  if (isPriceOrShare(text.slice(0, figure.at), text.slice(figure.at + figure.raw.length))) return [];
  const clock = figure.values.map((value) => `${CLOCK}${value}`);
  return clock.some((value) => accepted.has(value)) ? clock : [];
}

/** Whether a source holds a figure a text states: a price only by a price in its currency, a share only by a share. */
export function heldBy(source: string, text: string, figure: { raw: string; at: number; values: readonly string[] }, language: string = "en"): boolean {
  const unitOf = (words: string, each: { raw: string; at: number }) => unitBeside(words.slice(0, each.at), words.slice(each.at + each.raw.length));
  const unit = unitOf(text, figure), whole = joined(source);
  if (unit === null) return backedBy(text, figure, valuesIn([source], language)).length > 0;
  return [language, "en"].some((as) => figuresOf(whole, as).some((each) => unitOf(whole, each) === unit && each.values.some((value) => figure.values.includes(value))));
}

/** Every value a text states: its figures, and its numbers written as
 *  words in the language's own (`numberWords`). */
export function valuesStated(text: string, language: string, numberWords: readonly string[]): Set<string> {
  const out = new Set(figuresOf(text, language).flatMap((figure) => figure.values));
  const words = new Map(numberWords.map((word, value) => [word, String(value)]));
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const value = words.get(word);
    if (value !== undefined) out.add(value);
  }
  return out;
}
