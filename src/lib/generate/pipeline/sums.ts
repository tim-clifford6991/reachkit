// SPEC §7 — sums worked out in code from a price the pack holds, so no figure on a page is the writer's own arithmetic.
// A price is read only where its text states one amount, charged now, and all of what it is paid per. Pure.
import { SHAPES } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { AMOUNT_RE, EVERY, FROM_BEFORE_RE, MONTH_RE, NOT_NOW_AFTER_RE, NOT_NOW_BEFORE_RE, PER_RE, RANGE_BEFORE_RE, RETIRED_RE, TAX_RE, UNIT, YEAR_RE } from "../price";
import { topicWords } from "../rules/gaps";
import { planToName } from "../rules/rivals";
import { templateOf } from "../templates";
import type { ContextPack, PackClaim } from "./pack";

/** A price and what it is paid per, outermost last ("€10 per user per month"). */
export interface Rate {
  value: number;
  /** The amount as its page writes it: "€1,200", "49 €". */
  written: string;
  /** The price's words, "from" and its units among them. */
  text: string;
  units: string[];
}

const UNIT_RE = new RegExp(`(?<![\\p{L}])(?:${UNIT}|${EVERY})(?![\\p{L}])`, "giu");
const WEEK_RE = /^(?:week|woche)$/i;
const overTime = (unit: string): boolean => MONTH_RE.test(unit) || WEEK_RE.test(unit);
/** Words that say a price holds only at the start. */
const OPENING_RE = /(?<!\p{L})(?:first|intro\p{L}*|trial|then|afterwards|ersten?|danach|probe\p{L}*)(?!\p{L})/iu;
const DIGITS_RE = /\d(?:[\d.,]*\d)?/;

/** The one price a text states, or `null` where it states none, several, a range, a former one, or terms not understood. */
export function rateOf(text: string): Rate | null {
  // A saving or a former price beside it is not what is charged now.
  const amounts = [...text.matchAll(AMOUNT_RE)].filter((each) => !NOT_NOW_BEFORE_RE.test(text.slice(0, each.index)) && !NOT_NOW_AFTER_RE.test(text.slice(each.index + each[0].length)));
  const at = amounts[0];
  if (at === undefined || amounts.length > 1 || RETIRED_RE.test(text)) return null;
  const head = text.slice(0, at.index), rest = text.slice(at.index + at[0].length);
  if (RANGE_BEFORE_RE.test(head)) return null;
  const per = PER_RE.exec(rest)?.[0] ?? "", tail = rest.slice(per.length), units = per.match(UNIT_RE) ?? [];
  // Words straight after the price may change what it buys, and a number after it a term; neither is guessed at.
  // A price card runs into its next line ("€29 /month Save €52 For small teams"): a price by time alone stands whatever
  // it buys, unless it is an opening one.
  const card = units.length > 0 && units.every(overTime) && /^\s+\p{Lu}/u.test(tail);
  if (OPENING_RE.test(tail) || (!card && (!/^\s*(?:$|[.,;:()!+])/.test(tail) || /\d/.test(tail)))) return null;
  const written = at[0].trim(), from = FROM_BEFORE_RE.exec(head)?.[0] ?? "";
  // A page may write a decimal either way ("49.90 €" on a German page); a mark before three digits groups them.
  const value = Number(DIGITS_RE.exec(written)![0].replace(/[.,](?=\d{3}(?!\d))/g, "").replace(",", "."));
  return Number.isFinite(value) && value > 0 ? { value, written, text: `${from}${written}${per}`.trim(), units } : null;
}

/** An amount in the rate's own currency and its sign's place, its digits as the page's language writes them. */
export function moneyAs(rate: Pick<Rate, "written">, value: number, language: Language): string {
  const cents = Math.round(value * 100) / 100, digits = Number.isInteger(cents) ? 0 : 2;
  return rate.written.replace(DIGITS_RE, new Intl.NumberFormat(language, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents));
}

/** The price a claim lets a sum run over: a competitor's only off its own page's prices, with its plan known; anybody
 *  else's only where it is said of no product. What code makes of it goes on the claim's `sums`. */
export function claimRate(claim: PackClaim): Rate | null {
  const competitor = claim.product !== undefined;
  return (competitor ? claim.kind === "rival_pricing" && planToName(claim) !== false : claim.about === undefined) ? rateOf(claim.passage) : null;
}

/** What the first of `texts` to say so says of tax, in its own words. */
export const taxNote = (texts: readonly string[]): string | undefined => texts.flatMap((text) => TAX_RE.exec(text)?.[0] ?? [])[0];

export interface WorkedSum {
  /** The price it starts from, in its page's words. */
  rate: string;
  /** Each unit in turn: how many, and what that comes to. `example`: the reader's own number stands there. */
  steps: { times: number; unit: string; is: string; example?: true }[];
}

/** The number a step multiplies by where the reader has one of their own. */
const EXAMPLE = 3;

/** What a rate comes to over its units: a month to a year, a week to a year, any other unit an example the reader changes.
 *  `null` where it is paid per nothing, or already by the year alone. */
export function workedSum(rate: Rate, language: Language): WorkedSum | null {
  let value = rate.value;
  const steps = rate.units.flatMap((unit) => {
    const year = MONTH_RE.test(unit) ? 12 : WEEK_RE.test(unit) ? 52 : null;
    if (year === null && YEAR_RE.test(unit)) return [];
    const times = year ?? EXAMPLE;
    value *= times;
    return [{ times, unit: unit.toLowerCase(), is: moneyAs(rate, value, language), ...(year === null ? { example: true as const } : {}) }];
  });
  return steps.length === 0 ? null : { rate: rate.text, steps };
}

/** The one sum a page carries, with the page its price was read from (`null`, the founder). */
export type PackSum = WorkedSum & { url: string | null };

/** The sum for a page that sets out cases on a search that asks what something costs: from the business's own price for
 *  it, else from one an outside page states of nobody's product. `null` where neither states one a sum can stand on. */
export function packSum(pack: Pick<ContextPack, "type" | "ideas" | "target" | "business" | "profile" | "claims">, language: Language): PackSum | null {
  const asked = [pack.target.question, ...pack.target.searches].join(" ");
  if (!SHAPES.asksPrice.test(asked) || !templateOf(pack).sections.some((slot) => slot.key === "cases")) return null;
  const topic = topicWords(asked), on = (text: string): boolean => [...topicWords(text)].some((word) => topic.has(word));
  const itself = (name: string): boolean => name.trim().toLowerCase() === pack.business.name?.trim().toLowerCase();
  const own = (pack.profile?.knowledge?.offerings ?? []).filter((offering) => itself(offering.name) || on(offering.name)).flatMap((offering) => offering.prices.map((text) => ({ text, url: /^https?:/.test(offering.from) ? offering.from : null })));
  const outside = pack.claims.filter((claim) => claim.product === undefined && claim.about === undefined && on(claim.passage)).map((claim) => ({ text: claim.passage, url: claim.url }));
  for (const { text, url } of [...own, ...outside]) {
    const rate = rateOf(text), sum = rate === null ? null : workedSum(rate, language);
    if (sum !== null) return { ...sum, url };
  }
  return null;
}
