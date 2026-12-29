// The five things a customer asks first, as a text reader finds them on a site's pages: what it sells, where, how to
// reach it, prices and opening hours. Each is quoted in the site's own words with the page it came from. They are read by
// their shape (a postcode after a street, two times beside weekdays, an amount beside a currency), and the names of days and
// currencies come from the platform in the page's own language, so no list of words decides. A doubtful match is left out.
import type { HTMLElement } from "node-html-parser";
import { identityOf } from "@/lib/business/identity";
import { FROM_BEFORE_RE, NOT_NOW_AFTER_RE, NOT_NOW_BEFORE_RE, PER_RE } from "@/lib/generate/price";
import { countryOfPostcode, languageOfText } from "@/lib/locale/read";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { parseMarkup } from "@/lib/markup";
import { prose } from "@/lib/measure/prose";
import { hoursInMarkup } from "@/lib/site-profile/knowledge/hours";
import { derivePurpose } from "@/lib/site-profile/purpose";
import { linesOf, linksOf, wordsIn } from "./lines";
import type { SitePage } from "./read";

export const FACTS = ["sells", "where", "contact", "prices", "hours"] as const;
export type Fact = (typeof FACTS)[number];

export interface Found {
  readonly fact: Fact;
  /** The site's own words. */
  readonly words: string;
  /** The page they were read from. */
  readonly url: string;
}

/** The line of a site's robots.txt that shuts a reader out, and the group it stands in, as written there. */
export interface ShutBy {
  readonly line: string;
  readonly group: string;
}

/** What a site's rules say to the reader of one AI beside ChatGPT. */
export interface ReaderRule {
  readonly ai: "claude" | "perplexity" | "google" | "copilot";
  readonly shut: ShutBy | null;
}

/** The tool's answer about one website: `open` where its rules let ChatGPT in, `unread` where they could not be read. */
export interface Readable {
  readonly url: string;
  readonly state: "open" | "unread" | "shut" | "empty" | "closed";
  /** What shuts ChatGPT out, where something does. */
  readonly shut: ShutBy | null;
  readonly readers: readonly ReaderRule[];
  readonly found: readonly Found[];
  readonly pages: number;
  readonly text: string;
}

const QUOTE_MAX = 160;
/** What is read of one text before it is cut to a quote. */
const TEXT_MAX = 1_000;
const clip = (text: string): string => {
  const said = text.slice(0, TEXT_MAX).replace(/\s+/g, " ").replace(/[\s/|·,;:–-]+$/, "").trim();
  if (said.length <= QUOTE_MAX) return said;
  const cut = said.slice(0, QUOTE_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), QUOTE_MAX / 2)).replace(/[\s,;:–-]+$/, "")}…`;
};

/** One page, parsed once for every fact. */
interface Read {
  readonly url: string;
  readonly root: HTMLElement;
  readonly lines: readonly string[];
  /** The page's languages: the one it declares and the one its words are in. */
  readonly languages: readonly string[];
  /** The nodes of its structured data that are the business itself. */
  readonly own: readonly Node[];
}
type Node = Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim() : "");

function ownNodes(root: HTMLElement): Node[] {
  const out: Node[] = [];
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const top = [JSON.parse(script.rawText) as unknown].flat().flatMap((value) => [value, ...(isNode(value) ? [value["@graph"]].flat() : [])]);
      for (const node of top) {
        if (!isNode(node)) continue;
        const kind = identityOf([node["@type"]].flat().filter((type): type is string => typeof type === "string"))?.kind;
        if (kind === "local_business" || kind === "organization") out.push(node);
      }
    } catch {
      // Structured data that is not JSON says nothing.
    }
  }
  return out;
}

/** The language of each tag, without its region or anything else a page may write after it. */
function languagesOf(tags: readonly (string | null | undefined)[]): string[] {
  return [...new Set(tags.flatMap((tag) => /^\s*([a-z]{2,3})(?![a-z])/i.exec(tag ?? "")?.[1]?.toLowerCase() ?? []))];
}

/** The home page is asked twice, before and after the site's other pages. */
const known = new WeakMap<SitePage, Read>();

function readOf(page: SitePage): Read | null {
  const before = known.get(page);
  const root = before === undefined ? parseMarkup(page.html) : null;
  if (root === null) return before ?? null;
  const examples = new Set(prose(page.html)?.examples ?? []);
  const lines = linesOf(root).filter((line) => !examples.has(line));
  const read = { url: page.url, root, lines, own: ownNodes(root), languages: languagesOf([root.querySelector("html")?.getAttribute("lang"), languageOfText(lines.join("\n")), "en"]) };
  known.set(page, read);
  return read;
}

// ── What it sells ──────────────────────────────────────────────────────────

/** Fewer words than this name a page or greet a visitor, and say nothing of what is sold. */
const SAYS_SOMETHING = 5;

function sellsOn(read: Read): string | null {
  const heading = (read.root.querySelector("h1")?.structuredText ?? "").slice(0, TEXT_MAX).replace(/\s+/g, " ").trim();
  const described = read.root.querySelectorAll("meta[name]").find((meta) => /^description$/i.test(meta.getAttribute("name") ?? ""))?.getAttribute("content") ?? "";
  for (const said of [described.slice(0, TEXT_MAX), heading]) if (wordsIn(said, SAYS_SOMETHING) >= SAYS_SOMETHING) return said;
  return null;
}

// ── Where it is ────────────────────────────────────────────────────────────

/** A postcode with the town after it, as most of the world writes it: "10115 Berlin", "1012 AB Amsterdam", "00-001 Warszawa". */
const POSTCODE_TOWN = /^(?:[A-Z]{1,3}[- ])?(?:\d{4,5}|\d{3} \d{2}|\d{2}-\d{3}|\d{4,5}-\d{3}|\d{4} ?[A-Z]{2}) \p{Lu}[\p{L}.'’ -]{1,40}/u;
/** A street with its number on either side: "Torstraße 12a", "12 rue de la Paix". A year is no house number: "Seit 1998" stands
 *  above "5000 Kunden" on many a page. */
const STREET = /^(?:\p{L}[\p{L}.'’ -]{2,50} ?(?!(?:19|20)\d{2}(?!\d))\d{1,4} ?[a-zA-Z]?(?:[-–/]\d{1,4}[a-z]?)?|(?!(?:19|20)\d{2} )\d{1,4}[a-zA-Z]?(?:[-–]\d{1,5})?,? \p{L}[\p{L}\d.'’ -]{2,50})$/u;
/** "5000 customers" over "10000 Orders" has the shape of a French address, so there a street needs a short number and two words. */
const COUNTED = /^(?:\d{4}|\d+\S* \S+$)/u;
/** Only America numbers houses past 9999; elsewhere five digits before a word are a count. */
const US_LONG_STREET = /^\d{5} \p{L}[\p{L}\d.'’ -]{2,50}$/u;
/** "Austin, TX 78701". */
const US_TOWN = /^(?:[A-Z]{2},?|\p{Lu}[\p{L}.' -]{1,40} [A-Z]{2}) \d{5}(?:-\d{4})?(?!\d)/u;
const JAPAN = /〒\s?\d{3}-\d{4}/;

function addressIn(lines: readonly string[]): string | null {
  // An address is written over a few short lines, or as the parts of one.
  const parts = lines.flatMap((line) => (line.length > 160 ? [""] : line.split(/\s*[,|•·]\s+/))).map((part) => part.trim());
  for (const [at, part] of parts.entries()) {
    if (JAPAN.test(part)) return [part, parts[at + 1] ?? ""].join(" ");
    const before = parts.slice(Math.max(0, at - 3), at);
    const inUs = US_TOWN.test(part);
    const isStreet = (each: string): boolean =>
      (STREET.test(each) && !(COUNTED.test(each) && /^\d/.test(part))) || (inUs && US_LONG_STREET.test(each));
    const street = before.map(isStreet).lastIndexOf(true);
    const town = POSTCODE_TOWN.test(part) || inUs || (part.length <= 60 && countryOfPostcode(part) !== null);
    if (town && street >= 0) return [...before.slice(street), part].join(", ");
  }
  return null;
}

function whereOn(read: Read): string | null {
  for (const node of read.own) {
    for (const address of [node.address].flat().filter(isNode)) {
      const town = textOf(address.addressLocality);
      if (town !== "") return [textOf(address.streetAddress), town, textOf(address.postalCode)].filter((part) => part !== "").join(", ");
    }
  }
  return addressIn(read.lines);
}

// ── How to reach it ────────────────────────────────────────────────────────

/** Read from where a word starts, so a long one is read once. */
const EMAIL = /(?<![\p{L}\d._%+-])[\p{L}\d._%+-]{1,64}@[\p{L}\d-]{1,63}(?:\.[\p{L}\d-]{1,63}){1,4}/gu;
/** Addresses a theme ships with. */
const SAMPLE_EMAIL = /@(?:example|domain|yourdomain|yoursite|email|mysite|sentry)\./i;
/** Addresses looked at on one page. */
const MAILS_MAX = 200;
/** A number written to be dialled: from its country, its area or its trunk digit. */
const PLAIN_PHONE = /(?:\+\s?\d|\(?0\d|(?<!\d)1[.\- ]\(?\d{3})[\d\s().\-/]{6,18}\d/;
const DATED = /[./-]\s?(?:19|20)\d{2}(?!\d)/;
const digitsIn = (text: string): number => text.replace(/\D/g, "").length;

function contactOn(read: Read): string | null {
  const text = read.lines.join("\n");
  const purpose = derivePurpose({ url: read.url, title: "", h1: "" });
  const site = registrableDomain(read.url);
  const phones: string[] = [];
  const mails: string[] = [];
  for (const { href, label: said } of linksOf(read.root)) {
    // The number itself is the text a reader finds, never a button that says "Call us".
    if (/^tel:/i.test(href) && digitsIn(said) >= 6 && said.length <= 60) phones.push(said);
    if (/^mailto:/i.test(href)) mails.push(...(said.match(EMAIL) ?? []));
  }
  // A number that is no link counts where it is written for the whole world, stands alone, or sits on a page about reaching the business.
  const forContact = purpose === "contact" || purpose === "legal";
  for (const line of read.lines) {
    const number = line.length <= 60 && !DATED.test(line) ? PLAIN_PHONE.exec(line)?.[0] : undefined;
    if (number === undefined || digitsIn(number) < 9 || digitsIn(number) > 15) continue;
    if (forContact || number.startsWith("+") || (line.length - number.length <= 2 && digitsIn(number) >= 10)) phones.push(line);
  }
  mails.push(...(text.match(EMAIL) ?? []).slice(0, MAILS_MAX).filter((mail) => registrableDomain(mail.split("@")[1] ?? "") === site));
  for (const node of read.own) {
    for (const from of [node, ...[node.contactPoint].flat().filter(isNode)]) {
      if (digitsIn(textOf(from.telephone)) >= 6) phones.push(textOf(from.telephone));
      if (textOf(from.email).includes("@")) mails.push(textOf(from.email).replace(/^mailto:/i, ""));
    }
  }
  return phones[0] ?? mails.find((mail) => !SAMPLE_EMAIL.test(mail)) ?? null;
}

// ── Prices ─────────────────────────────────────────────────────────────────

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const amounts = new Map<string, RegExp>();
const AMOUNTS_KEPT = 30;

/** An amount with its currency: any currency sign, any ISO code, and the letters the page's own language writes for one ("zł", "kr"). */
function amountIn(languages: readonly string[]): RegExp {
  const key = languages.join();
  const known = amounts.get(key);
  if (known !== undefined) return known;
  const codes = Intl.supportedValuesOf("currency");
  const local = languages.flatMap((language) =>
    codes.map((currency) => new Intl.NumberFormat(language, { style: "currency", currency }).formatToParts(1).find((part) => part.type === "currency")?.value ?? "")
  );
  const letters = [...new Set([...codes, ...local])].filter((mark) => /^\p{L}{2,4}\.?$/u.test(mark)).map(escaped).join("|");
  const mark = `(?:\\p{Sc}|(?<!\\p{L})(?:${letters})(?!\\p{L}))`;
  const number = String.raw`\d{1,3}(?:[.,'’\u00a0 ]\d{3})+(?:[.,]\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?`;
  const made = new RegExp(`${mark}\\s?(?:${number})(?![\\d])|(?<![\\d.,])(?:${number})(?:[.,][-–])?\\s?${mark}`, "gu");
  if (amounts.size >= AMOUNTS_KEPT) amounts.delete(amounts.keys().next().value ?? "");
  amounts.set(key, made);
  return made;
}

/** "$2M", "€5 million", "3 Mio. €": a size, never a price. */
const SIZE_AFTER = /^(?:[+]?\s?(?:k|m|mm|bn?|tn|mrd|mi[lo]\p{L}*|bi\p{L}*)(?!\p{L})|\d)/iu;
/** "/mo", "/ Monat", "/Nutzer": a unit after a slash, in any language. */
const UNIT_AFTER = /^\s?\/\s?\p{L}/u;
const PRICE_LINE_MAX = 90;
/** Beside the amount itself a price tag says next to nothing. */
const TAG_LETTERS = 14;
/** Fewer bare price tags than this may be an offer or a cart, and are no list of prices. */
const TAGS_IN_A_LIST = 3;
/** A longer line above a price is a sentence, not the name of what it buys. */
const NAME_MAX = 40;

/** What a line says first of the unit a price is charged by: "per month", "pro Monat". */
const unitOf = (line: string): string => PER_RE.exec(` ${line}`)?.[0].trim() ?? "";

/** A price drawn over several blocks ("$", "49", "/mo") as the one line it reads as. */
function joinedPrices(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const last = out[out.length - 1] ?? "";
    const goesOn = /[\d\p{Sc}]$/u.test(last) && last.length < PRICE_LINE_MAX;
    if (/^\p{Sc}$/u.test(last) || (goesOn && /^[.,]\d{2}\b/.test(line))) out[out.length - 1] = `${last}${line}`;
    else if (goesOn && line.length <= PRICE_LINE_MAX && (/^(?:\/\s?\p{L}|\p{Sc}$)/u.test(line) || unitOf(line) !== "")) out[out.length - 1] = `${last} ${line}`;
    else out.push(line);
  }
  return out;
}

/** What the amount is for, where the line above it is a name and no sentence. */
function named(above: string, line: string): string {
  return above.length <= NAME_MAX && /^\p{L}.*\p{L}{2}/u.test(above) && !/[.:!?]$/.test(above) ? `${above}: ${line}` : line;
}

function pricesOn(read: Read): string | null {
  const lines = joinedPrices(read.lines);
  const pricing = derivePurpose({ url: read.url, title: "", h1: "" }) === "pricing";
  const amount = amountIn(read.languages);
  const tags: string[] = [];
  let listed: string | null = null;
  for (const [at, line] of lines.entries()) {
    if (line.length > PRICE_LINE_MAX || line.includes("%")) continue;
    for (const match of line.matchAll(amount)) {
      const before = line.slice(0, match.index), after = line.slice(match.index + match[0].length);
      if (!/[1-9]/.test(match[0]) || SIZE_AFTER.test(after) || NOT_NOW_BEFORE_RE.test(before) || NOT_NOW_AFTER_RE.test(after)) continue;
      const label = /\p{L}{3}/u.test(before) ? line : named(lines[at - 1] ?? "", line);
      if (UNIT_AFTER.test(after) || (PER_RE.exec(after)?.[0] ?? "") !== "") return label;
      if (pricing || FROM_BEFORE_RE.test(before)) listed ??= label;
      // A tag in a list names what it prices.
      if (label !== match[0] && (before + after).replace(/\P{L}/gu, "").length <= TAG_LETTERS) tags.push(label);
      break;
    }
  }
  return listed ?? (tags.length >= TAGS_IN_A_LIST ? tags[0]! : null);
}

// ── Opening hours ──────────────────────────────────────────────────────────

const TIME = String.raw`\d{1,2}(?:[:.h]\d{2})?\s?(?:[ap]\.?m\.?|uhr|h|hrs)?`;
const SPAN = new RegExp(String.raw`(?<![\d.,:])(${TIME})\D{1,8}(${TIME})(?![\d.,:]*\d)`, "iu");
/** Two bare numbers are a count of days or people; a time shows its minutes or its mark. */
const TIMED = /\d[:.h]\d{2}|\d\s?(?:[ap]\.?m|uhr|h\b)/i;

const HOURS_WORDS_BESIDE = 12;

const names = (languages: readonly string[], field: "weekday" | "month", styles: readonly ("long" | "short")[], count: number): Set<string> =>
  new Set(languages.flatMap((language) => styles.flatMap((style) => {
    const format = new Intl.DateTimeFormat(language, { [field]: style, timeZone: "UTC" });
    return Array.from({ length: count }, (_, i) => format.format(Date.UTC(2026, field === "month" ? i : 0, field === "month" ? 1 : i + 5)).toLowerCase().replace(/\.$/, ""));
  })));

function hoursOn(read: Read): string | null {
  const [marked] = hoursInMarkup(read.root, read.url);
  if (marked !== undefined) return marked;
  const days = names(read.languages, "weekday", ["long", "short"], 7);
  const months = names(read.languages, "month", ["long"], 12);
  const seen = new Set<string>();
  const said: string[] = [];
  let open: { days: string[]; line: string; at: number } | null = null;
  for (const [at, line] of read.lines.entries()) {
    if (line.length > 200) continue;
    const words = line.toLowerCase().match(/\p{L}+(?:-feira)?/gu) ?? [];
    // A day beside a date is an event's.
    if (words.some((word) => months.has(word))) continue;
    const named = words.filter((word) => days.has(word));
    // The same day again is another branch's hours, or another team's.
    if (seen.size >= 2 && named.some((day) => seen.has(day))) break;
    if (named.length > 0) open = { days: named, line: "", at };
    const span = SPAN.exec(line);
    // A sentence that names a day and a time is about something; a line of hours is little else.
    const beside = words.filter((word) => !days.has(word)).length;
    if (span === null || beside > HOURS_WORDS_BESIDE || !TIMED.test(span[0]) || open === null || at - open.at > 2) {
      if (named.length > 0 && open !== null) open.line = line;
      continue;
    }
    for (const day of open.days) seen.add(day);
    said.push(open.line === "" ? line : `${open.line} ${line}`);
    open = null;
  }
  return seen.size >= 2 ? [...new Set(said)].join("; ") : null;
}

// ── The five together ──────────────────────────────────────────────────────

const READERS: Readonly<Record<Fact, (read: Read) => string | null>> = { sells: sellsOn, where: whereOn, contact: contactOn, prices: pricesOn, hours: hoursOn };

/** Each fact from the first page that gives it, in the order the pages were read: the home page first. */
export function factsFound(pages: readonly SitePage[]): Found[] {
  const reads = pages.map(readOf).filter((read): read is Read => read !== null);
  // A pricing page says what is charged today; any other page may only mention an amount.
  const isPricing = (read: Read): boolean => derivePurpose({ url: read.url, title: "", h1: "" }) === "pricing";
  const forPrices = [...reads.filter(isPricing), ...reads.filter((read) => !isPricing(read))];
  return FACTS.flatMap((fact) => {
    // Only the home page says what the business as a whole sells.
    for (const read of fact === "sells" ? reads.slice(0, 1) : fact === "prices" ? forPrices : reads) {
      const words = READERS[fact](read);
      if (words !== null) return [{ fact, words: clip(words), url: read.url }];
    }
    return [];
  });
}
