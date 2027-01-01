// Where a live page states a changed figure or names a changed offering as the business's own, and how each place is
// corrected: a swap where the place is that price alone, or gives that one count and the new sentence one of the same unit, or is the old
// passage word for word, and otherwise the words the one small call rewrites; nothing is ever removed. A place that names a rival and not the
// business states the rival's figure and is never touched. Pure: no I/O, no clock, no model call.
import type { Language } from "@/lib/locale/locales";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { namesSite, says } from "@/lib/measure/drivers";
import { daysIn, daysNear } from "@/lib/generate/pipeline/dated";
import { MONTH_RE, PER_RE, YEAR_RE } from "@/lib/generate/price";
import { rateOf, resummed, summedIn } from "@/lib/generate/pipeline/sums";
import { linksOf, renderOf, sourceBlocksOf, splitSentences, withoutReferenceLists } from "@/lib/generate/rules/text";
import { escapeRegExp } from "@/lib/regexp";
import { addDays } from "@/lib/scan/weekly/week";
import { fold, samePeriod, squash, type FactChange } from "./detect";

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
  /** Every table row a cell with these words stands in, each under its heading row: what its figure is of. */
  row?: string;
  /** Each table cell with these words that is the business's own, as its line and its place in it: a rival's may read the same. */
  at?: readonly (readonly [number, number])[];
  /** Of an ended offer: the amounts here worked out from its price, a year's or a saving. */
  worked?: string[];
  /** It states nothing of an ended offer, yet stands beside a place that does and may lean on it: "you keep that price". */
  beside?: true;
}

/** A place as it stands; `block` is the section, answer or table row it shares, `table` its table and `column` that column's own heading. */
interface PlaceOf {
  place: Place;
  text: string;
  row?: string;
  block?: string;
  table?: number;
  at?: readonly [number, number];
  column?: string;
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

/** A month or a year as words beside a price name it: "billed monthly", "per year", "Jahrespreis". */
const PERIOD = String.raw`(?:(?:an?|per|each|every|pro|im|ein|jede[nrs]?)\s+(?:(month|monat)|(year|annum|jahr))|(monthly|monatlich\p{L}*|monats\p{L}+)|(yearly|annual(?:ly)?|jährlich\p{L}*|jahres\p{L}+|p\.\s?a\.|12[\s-](?:months?|monate)))(?!\p{L})`;
const PERIOD_AFTER_RE = new RegExp(String.raw`^[\s,(]*(?:(?:if|when|for|billed|paid|charged|bei|für)\s+){0,2}${PERIOD}`, "iu");
const PERIOD_BEFORE_RE = new RegExp(String.raw`(?<!\p{L})${PERIOD},?(?:\s+[\p{L}'’]+){0,3}\s*[:.|–-]?\s*$`, "iu");
/** The words after a price's period where they lead to the next price, so the period may be that one's: "€79 yearly €790". */
const LEADS_RE = /^(?:\s+(?!(?:or|and|then|oder|und|dann)\s)\p{L}+){0,2}[\s:|]*$/iu;
const JOINED_RE = /^,?\s*(?:[-–—/|]|or|and|to|oder|und|bis)\s*$/iu;

const THEN_RE = /(?<!\p{L})(?:then|afterwards|danach|dann)\s*$/iu, STOP_RE = /(?<!\d)[.!?]\s/u;

/** A price with what it is paid per: "month", "year" or another unit, "" where nothing says, "?" where it may be either of two.
 *  `assumed`: only the price it replaces says so. */
type PaidPrice = Figure & { per: string; assumed: boolean };

/** The prices of one currency a text states, each with what it is paid per. One with none of its own is paid per `base`,
 *  unless it is joined to a price paid per something else: "€79 or €790 a year" does not say what €79 is for. */
export function paidPrices(text: string, unit: string, language: Language, base = ""): PaidPrice[] {
  const named = (found: RegExpExecArray | null) => (found === null ? "" : (found[1] ?? found[3]) !== undefined ? "month" : "year");
  let read = 0;
  const all = figuresIn(text, language, true).filter((figure) => figure.kind === "price").map((figure) => {
    const start = figure.at - figure.raw.search(/\d/);
    return { figure, start, end: start + figure.raw.length };
  });
  const own = all.map(({ figure, start, end }, n) => {
    const rest = text.slice(end, all[n + 1]?.start), units = PER_RE.exec(rest)![0], before = named(PERIOD_BEFORE_RE.exec(text.slice(read, start))), loose = PERIOD_AFTER_RE.exec(rest);
    const words = units.toLowerCase().match(/\p{L}+/gu) ?? [], period = words.find((word) => MONTH_RE.test(word) || YEAR_RE.test(word));
    // "a month" can only be this price's; a bare "monthly" before another price may be the next one's.
    const next = loose !== null && (loose[3] ?? loose[4]) !== undefined && all[n + 1] !== undefined && LEADS_RE.test(rest.slice(loose[0].length));
    const taken = next ? 0 : Math.max(units.length, loose?.[0].length ?? 0);
    read = end + taken;
    const per = next ? before || "?" : period !== undefined ? (MONTH_RE.test(period) ? "month" : "year") : named(loose) || words.at(-1) || before;
    return { ...figure, per, joined: all[n + 1] !== undefined && JOINED_RE.test(rest.slice(taken)) };
  });
  const beside = (n: number) => [own[n]!.joined ? own[n + 1]!.per : "", own[n - 1]?.joined === true ? own[n - 1]!.per : ""];
  // "€490 a year until 15 January, then €790": a sentence of just the two says it of both.
  const between = (n: number) => (all[n - 1] === undefined || all[n] === undefined ? ". " : text.slice(all[n - 1]!.end, all[n]!.start));
  const follows = (n: number) => (n > 0 && THEN_RE.test(between(n)) && STOP_RE.test(between(n - 1)) && STOP_RE.test(between(n + 1)) ? own[n - 1]!.per : "");
  return own.map((price, n) => ({ ...price, per: price.per || follows(n), assumed: false })).map((price, n) => ({ ...price, assumed: price.per === "", per: price.per || (beside(n).some((per) => !["", base].includes(per)) ? "?" : base) })).filter((price) => price.key === unit);
}

/** What the site says a change's old price is paid per. */
const sitePer = (change: FactChange, values: readonly string[], language: Language): string =>
  [change.now, change.was].flatMap((text) => paidPrices(text, change.unit, language)).find((price) => price.per !== "" && price.values.some((value) => values.includes(value)))?.per ?? "";

/** The prices a change brings, each with what the site says it is paid per: of a price that ends, those of its sentence that are not the ending ones. */
export function freshOf(change: FactChange, language: Language): PaidPrice[] {
  const pers = new Set(change.old.map((old) => sitePer(change, [old], language)));
  const base = pers.size === 1 ? [...pers][0]! : "?", ending = (price: PaidPrice) => price.values.some((value) => change.old.includes(value));
  const prices = paidPrices(change.now, change.unit, language, base).filter((price) => change.until === undefined || !ending(price));
  // Beside a second new price, nothing says what an unlabelled one is paid per.
  const several = new Set(prices.filter((price) => !ending(price)).map((price) => price.values[0])).size > 1;
  return several ? prices.map((price) => (price.assumed && !ending(price) ? { ...price, per: "?" } : price)) : prices;
}

/** The price that follows one of a change's old prices, paid per the same: `null` where the site states none that is. `per` is what a place says the old one is paid per. */
export function nextOf(change: FactChange, old: readonly string[], language: Language, per = ""): PaidPrice | null {
  const fresh = freshOf(change, language), site = sitePer(change, old, language), paid = per || site;
  if (paid === "" || paid === "?") {
    const alike = paid === "" ? fresh : fresh.filter((price) => price.per === "?");
    return new Set(alike.map((price) => price.per)).size === 1 && (alike[0]!.per !== "?" || new Set(alike.map((price) => price.values[0])).size === 1) ? alike[0]! : null;
  }
  return per !== "" && !["", "?", per].includes(site) ? null : (fresh.find((price) => price.per === paid) ?? fresh.find((price) => price.per === "") ?? null);
}

/** Whether a place states an old price as paid per something the site gives no new price for, so no true price can be told. */
function untold(text: string, change: FactChange, language: Language): boolean {
  if (change.kind !== "price" || (change.still ?? []).length > 0) return false;
  return paidPrices(text, change.unit, language).some((price) => price.values.some((value) => change.old.includes(value)) && !["", "?"].includes(price.per || sitePer(change, price.values, language)) && freshOf(change, language).length > 0 && nextOf(change, price.values, language, price.per) === null);
}

/** Whether a text names the last day of an ended offer or the day after, with its year or none. */
export const namesEnd = (text: string, until: string): boolean => daysNear(text, new Date(until)).some((day) => day === until || day === addDays(until, 1));

/** The amounts a text states that an ended offer's price comes to: a year of it, or what it saved, a month and a year. */
function workedIn(text: string, change: FactChange, language: Language): string[] {
  const sums = change.old.flatMap((value) => {
    const old = Number(value), next = Number(nextOf(change, [value], language)?.values[0]);
    return [old * 12, old * 52, next - old, (next - old) * 12];
  }).filter((sum) => sum > 0);
  return figuresIn(text, language, true).filter((figure) => figure.kind === "price" && figure.key === change.unit).flatMap((figure) => figure.values.filter((value) => !change.old.includes(value) && sums.some((sum) => Math.abs(sum - Number(value)) < 0.005)));
}

/** Whether a text states one of these values of a change's own kind and unit. */
const states = (text: string, change: FactChange, values: readonly string[], language: Language): boolean =>
  figuresIn(text, language, true).some((figure) => figure.kind === change.kind && figure.key === change.unit && figure.values.some((value) => values.includes(value)));

/** A price or a sum standing alone, with the next price in its place; `null` where any other word stands beside it. */
function swappedAlone(text: string, old: string, fresh: string, language: Language): string | null {
  const plain = renderOf(text).replace(/\s+/g, " ").trim(), sum = summedIn(plain);
  return rateOf(plain)?.text === plain ? text.replace(old, fresh) : sum !== null && plain.startsWith(sum.is) && /^[^(]*\([^()]*\)$/.test(plain) ? resummed(text, fresh, language) : null;
}

/** The price that follows the one old price a place states. */
const nextIn = (text: string, change: FactChange, language: Language): PaidPrice | null => {
  const old = paidPrices(text, change.unit, language).find((price) => price.values.some((value) => change.old.includes(value)));
  return old === undefined ? null : nextOf(change, old.values, language, old.per);
};

/** A place telling of an offer that ends: only a price or a sum standing alone is fixed in code, since any other word there
 *  may be the offer's own term. A place naming only a rival is left to `mentionsOn`. */
function endingIn(text: string, place: Place, change: FactChange & { until: string }, whose: Whose, language: Language): Mention | null {
  if (rivalOnly(text, whose)) return null;
  const old = figuresIn(text, language, true).filter((figure) => figure.kind === "price" && figure.key === change.unit && figure.values.some((value) => change.old.includes(value)));
  // An amount beside a competitor's name is as likely theirs, or the gap between the two.
  const worked = whose.rivals.some((rival) => says(text, rival)) ? [] : workedIn(text, change, language);
  if (old.length === 0 && worked.length === 0 && !namesEnd(text, change.until)) return null;
  const fresh = old.length === 1 ? nextIn(text, change, language) : null, swap = fresh === null || old.length !== 1 || (change.still ?? []).length > 0 ? null : swappedAlone(text, old[0]!.raw, fresh.raw, language);
  return { place, text, set: change.key, fix: swap === null || swap === text ? "call" : { swap }, ...(worked.length === 0 ? {} : { worked }) };
}

/** How one place stating `change`'s old figure or item is corrected, or `null` where it is not a mention. */
export function mentionIn(text: string, place: Place, change: FactChange, whose: Whose, language: Language): Mention | null {
  if (change.kind === "offering") {
    if (!namesOld(text, change) || rivalOnly(text, whose)) return null;
    const whole = change.now !== "" && change.old.some((old) => squash(text) === squash(old));
    return { place, text, set: change.key, fix: whole ? { swap: squash(change.now) } : "call" };
  }
  if (change.until !== undefined) return endingIn(text, place, { ...change, until: change.until }, whose, language);
  const mine = (figure: { kind: string; key: string }) => figure.kind === change.kind && figure.key === change.unit;
  const stated = figuresIn(text, language, true).filter(mine);
  if (!stated.some((figure) => figure.values.some((value) => change.old.includes(value))) || !samePeriod([text], change, language)) return null;
  const fresh = figuresIn(change.now, language).filter(mine);
  const own = new Set(stated.flatMap((figure) => figure.values));
  // A moved deadline: only a place stating the old bound (that day, or the day either side of it) is rewritten, never swapped.
  const ended = daysIn(change.was).filter((day) => !daysIn(change.now).includes(day));
  if (ended.length > 0 && change.old.every((value) => fresh.some((figure) => figure.values.includes(value)))) {
    const near = ended.flatMap((day) => [-1, 0, 1].map((step) => addDays(day, step)));
    return daysIn(text).some((day) => near.includes(day)) && !rivalOnly(text, whose) ? { place, text, set: change.key, fix: "call" } : null;
  }
  // A place that told of the change before it came still gives the old price beside a day now past.
  const told = daysIn(text).some((day) => day < change.readAt.slice(0, 10));
  if (!told && fresh.length > 0 && fresh.every((figure) => figure.values.some((value) => own.has(value)))) return null;
  if (rivalOnly(text, whose)) return null;
  const one = (change.still ?? []).length === 0 && new Set(fresh.flatMap((figure) => figure.values)).size === 1;
  // Words beside a price may be terms of the old one, so only a price standing alone is swapped.
  if (change.kind === "price") {
    const old = stated.filter((figure) => figure.values.some((value) => change.old.includes(value))), next = one && old.length === 1 ? nextIn(text, change, language) : null, swap = next === null ? null : swappedAlone(text, old[0]!.raw, next.raw, language);
    return { place, text, set: change.key, fix: swap === null || swap === text ? "call" : { swap } };
  }
  // It computes or compares with the figure where it names a rival, gives a share, or states another count of the same thing.
  const compares = whose.rivals.some((rival) => says(text, rival)) || /%/.test(text) || stated.length > 1;
  const fix = one && !compares ? { swap: text.replace(stated[0]!.raw, fresh[0]!.raw) } : ("call" as const);
  return { place, text, set: change.key, fix };
}

/** A text's sentences by block, in Markdown. A German day ends in a full stop ("bis 15. Januar"), which ends no sentence. */
const sentencesIn = (markdown: string, language: Language): string[][] =>
  sourceBlocksOf(markdown).map(({ raw }) => {
    let to = 0;
    const out: { text: string; from: number }[] = [];
    for (const piece of splitSentences(raw)) {
      const from = raw.indexOf(piece, to), last = out.at(-1);
      to = from + piece.length;
      if (last !== undefined && language === "de" && /\d\.$/.test(last.text)) last.text = raw.slice(last.from, to);
      else out.push({ text: piece, from });
    }
    return out.map((each) => each.text).filter((text) => renderOf(text).trim() !== "" || linksOf(text).length > 0);
  });

/** The body's sentences and its table's cells and column headings, each with its place. A table row or column naming only a rival is the rival's. */
function bodyPlaces(markdown: string, whose: Whose, language: Language): PlaceOf[] {
  const lines = markdown.split("\n");
  const prose = lines.map((line) => (TABLE_ROW.test(line) ? "" : line)).join("\n");
  let section = 0, table = 0;
  const out: PlaceOf[] = sentencesIn(prose, language).flatMap((block) => {
    if (/^\s*#/.test(block[0] ?? "")) section++;
    return block.map((raw) => ({ place: "body" as const, text: raw.replace(ITEM_MARK, ""), block: `s${section}` }));
  });
  let header: string[] | null = null, top = "";
  lines.forEach((line, n) => {
    if (!TABLE_ROW.test(line)) return void (header = null);
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    if (TABLE_RULE.test(line)) return;
    const heads = header === null && TABLE_RULE.test(lines[n + 1] ?? "");
    if (heads) [header, top, table] = [cells, `${line.trim()}\n`, table + 1];
    cells.forEach((cell, at) => {
      const column = header?.[at] ?? "";
      if (!((!heads && rivalOnly(cells[0] ?? "", whose)) || rivalOnly(column, whose))) out.push({ place: "cell", text: cell, row: heads ? line.trim() : `${header === null ? "" : top}${line.trim()}`, block: `r${n}`, at: [n, at], ...(header === null ? {} : { table }), ...(heads ? {} : { column }) });
    });
  });
  return out;
}

/** The business's own cells with the same words, corrected as one, and where they stand. */
const cellsOf = (places: readonly PlaceOf[], place: Place, text: string): PlaceOf[] => (place === "cell" ? places.filter((each) => each.place === place && each.text === text) : []);
const whereOf = (cells: readonly PlaceOf[]): Pick<Mention, "row" | "at"> => (cells.length === 0 ? {} : { row: [...new Set(cells.map((each) => each.row!))].join("\n"), at: cells.map((each) => each.at!) });

/** What stands beside the places that tell of an ended offer, on a page the call reads: the rest of their section, answer or
 *  table row, their column's heading, any place giving the price that follows, and a sentence naming only a rival that states
 *  the ended one, since it may be ours it states. */
function besideOf(places: readonly PlaceOf[], out: readonly Mention[], ending: readonly FactChange[], whose: Whose, language: Language): Mention[] {
  const offers = out.filter((mention) => ending.some((change) => change.key === mention.set)), told = new Set(offers.map((mention) => `${mention.place}|${mention.text}`)), set = offers.find((mention) => mention.fix === "call")?.set;
  if (set === undefined) return [];
  const near = places.filter((each) => told.has(`${each.place}|${each.text}`)), blocks = new Set(near.flatMap((each) => each.block ?? [])), columns = new Set(near.flatMap((each) => each.column ?? []));
  const nexts = ending.map((change) => freshOf(change, language).flatMap((figure) => figure.values)), priced = (text: string) => ending.some((change, n) => states(text, change, rivalOnly(text, whose) ? change.old : nexts[n]!, language));
  const beside = places.filter((each) => /\p{L}/u.test(renderOf(each.text)) && ((each.block !== undefined && blocks.has(each.block)) || (each.place === "cell" && columns.has(each.text)) || priced(each.text)) && !out.some((mention) => mention.text === each.text));
  return [...new Map(beside.map((each) => [`${each.place}|${each.text}`, each])).values()].map(({ place, text }) => ({ place, text, set, fix: "call" as const, beside: true as const, ...whereOf(cellsOf(places, place, text)) }));
}

/** A text with each sum run again in place of the old one. */
export const withSums = (text: string, sums: readonly (readonly [string, string])[]): string =>
  sums.reduce((said, [from, to]) => said.split(new RegExp(`(?<![\\d.,])${escapeRegExp(from)}(?!\\d|[.,]\\d)`, "u")).join(to), text);

/** Every place of a live version a figure may stand. */
function placesOf(words: LiveWords, whose: Whose, language: Language): PlaceOf[] {
  return [
    { place: "title", text: words.title },
    ...(words.heading === null ? [] : [{ place: "heading" as const, text: words.heading }]),
    ...(words.description === null ? [] : [{ place: "description" as const, text: words.description }]),
    ...words.faq.flatMap((pair, n) => [{ place: "question" as const, text: pair.question, block: `a${n}` }, ...sentencesIn(pair.answer, language).flat().map((text) => ({ place: "answer" as const, text, block: `a${n}` }))]),
    ...bodyPlaces(words.body, whose, language),
  ];
}

/** The changes a live version states the old price of where the site does not say which price follows it. */
export function unclearOn(words: LiveWords, changes: readonly FactChange[], whose: Whose, language: Language, places = placesOf(words, whose, language)): FactChange[] {
  return changes.filter((change) => places.some(({ place, text }) => untold(text, change, language) && mentionIn(text, place, change, whose, language) !== null));
}

/** Whether a live version states one of these values of a change as the business's own. */
export const statesOn = (words: LiveWords, change: FactChange, values: readonly string[], whose: Whose, language: Language): boolean =>
  placesOf(words, whose, language).some(({ text }) => !rivalOnly(text, whose) && states(text, change, values, language));

/** Every mention of every set on one live version, and each sentence of the business's own repeating a yearly sum its table ran again. */
export function mentionsOn(words: LiveWords, all: readonly FactChange[], whose: Whose, language: Language): Mention[] {
  const places = placesOf(words, whose, language), unclear = unclearOn(words, all, whose, language, places);
  // A page is corrected whole or left as it is. A count with no period is the one the page gives a period elsewhere.
  const own = places.flatMap(({ text }) => (rivalOnly(text, whose) ? [] : [text])), changes = all.filter((change) => !unclear.includes(change) && samePeriod(own, change, language));
  const out: Mention[] = [], ending = changes.filter((change) => change.until !== undefined);
  // The day a source was read or published is its own, whatever ended on it.
  const said = ending.length === 0 ? words.body : withoutReferenceLists(words.body);
  // A table giving the next price or the last day as well tells old buyers from new, so its bare prices are no code's to swap.
  const nexts = ending.map((change) => freshOf(change, language).flatMap((figure) => figure.values)), told = new Set(places.flatMap((each) => (each.table !== undefined && ending.some((change, n) => namesEnd(each.text, change.until!) || states(each.text, change, nexts[n]!, language)) ? [each.table] : [])));
  for (const { place, text } of places) {
    const alikes = cellsOf(places, place, text), where = whereOf(alikes);
    // One place is corrected once: a swap fixes one set, so a place two sets name is rewritten whole.
    const found = changes.map((change) => mentionIn(text, place, change, whose, language)).filter((mention) => mention !== null).filter((mention) => place !== "body" || said.includes(text) || !ending.some((change) => change.key === mention.set && !states(text, change, change.old, language)));
    const [first, ...others] = found, alike = others.every((other) => typeof other.fix === "object" && typeof first?.fix === "object" && other.fix.swap === first.fix.swap && ending.some((change) => change.key === other.set));
    const mention = first === undefined || (alike && !(ending.some((change) => change.key === first.set) && alikes.some((each) => each.table !== undefined && told.has(each.table)))) ? first : { ...first, fix: "call" as const };
    if (mention !== undefined && !out.some((held) => held.place === place && held.text === text)) out.push({ ...mention, ...where });
  }
  const sums = out.flatMap(({ text, fix }) => (typeof fix === "object" && / × /.test(text) ? [[summedIn(text)?.is, summedIn(fix.swap)?.is] as const] : [])).filter((pair): pair is readonly [string, string] => pair[0] !== undefined && pair[1] !== undefined);
  for (const { place, text } of sums.length === 0 ? [] : places) {
    const swap = withSums(text, sums), held = out.find((mention) => mention.place === place && mention.text === text);
    if (swap === text || rivalOnly(text, whose) || (typeof held?.fix === "object" && summedIn(text) !== null)) continue;
    const set = out.find((mention) => summedIn(mention.text) !== null)!.set;
    if (held === undefined) out.push({ place, text, set, ...whereOf(cellsOf(places, place, text)), ...(ending.some((change) => change.key === set) ? { fix: "call" as const, sums } : { fix: { swap } }) });
    else if (typeof held.fix === "object") held.fix = { swap: withSums(held.fix.swap, sums) };
    else held.sums = sums;
  }
  return [...out, ...besideOf(places, out, ending, whose, language)];
}
