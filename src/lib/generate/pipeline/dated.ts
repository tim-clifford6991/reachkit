// SPEC §7 *Two pools of facts*: every outside page read is dated from its own markup, a visible line, its address or
// the SERP that found it, at 0¢. A date is read, never guessed: a future date, and a modified date before the published
// one or on the read day (a site-wide stamp), are dropped, and the HTTP `Last-Modified` header is never read, because a CDN stamps it at render time.
import type { HTMLElement } from "node-html-parser";
import { parseMarkup } from "@/lib/markup";
import { LANGUAGE_PACKS, languagePack } from "@/lib/locale/language";
import { LANGUAGES, type Language } from "@/lib/locale/locales";
import { visibleText } from "@/lib/measure/parse";
import { withBefore } from "../fact";
import type { SourcedFact } from "./grounding";

/** Where a page's date was read, in the order the sources are tried. */
export type DatedBy = "jsonld" | "meta" | "visible" | "time" | "url" | "serp";

/** A page's own dates, as days (`YYYY-MM-DD`). */
export interface PageDates {
  publishedAt?: string;
  modifiedAt?: string;
  datedBy?: DatedBy;
}

/** A claim's dates: its page's, whether its date matters (`dated`) or not (`evergreen`), and the day or year it is aged by. */
export interface ClaimDates extends PageDates {
  timeliness?: "evergreen" | "dated";
  ageAt?: string;
  /** When the event a news claim reports happened or takes effect, as its page states it: a day, or a month and year. Absent where the page does not say. */
  eventOn?: string;
}

const NODE_TYPES = new Set(["article", "blogposting", "newsarticle", "report", "webpage"]);
const PUBLISHED_NAMES = new Set(["article:published_time", "datepublished", "date", "pubdate", "publish-date", "og:published_time"]);
const MODIFIED_NAMES = new Set(["article:modified_time", "og:updated_time", "datemodified"]);

/** The day a stated date names: its own `YYYY-MM-DD` where it leads with one, so a time zone never moves the day. */
const day = (value: unknown): string | undefined => {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const lead = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (lead !== null) return iso(Number(lead[1]), Number(lead[2]), Number(lead[3]));
  const at = new Date(value.trim());
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString().slice(0, 10);
};

/** A real calendar day, or none: 31 February is no date. */
function iso(year: number, month: number, date: number): string | undefined {
  const at = new Date(Date.UTC(year, month - 1, date));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === date ? at.toISOString().slice(0, 10) : undefined;
}

/** The JSON-LD nodes of a page, `@graph` and arrays opened. */
function ldNodes(root: HTMLElement): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node !== null && typeof node === "object") {
      out.push(node as Record<string, unknown>);
      walk((node as { "@graph"?: unknown })["@graph"]);
    }
  };
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(script.textContent));
    } catch {
      // A broken block states nothing.
    }
  }
  return out;
}

const typed = (node: Record<string, unknown>): boolean => [node["@type"]].flat().some((type) => typeof type === "string" && NODE_TYPES.has(type.toLowerCase()));

/** Every supported language's month names, long and short, lower case, to the month's number. */
const MONTHS: ReadonlyMap<string, number> = new Map(
  Object.keys(LANGUAGES).flatMap((language) =>
    (["long", "short"] as const).flatMap((month) =>
      Array.from({ length: 12 }, (_, at) => [new Intl.DateTimeFormat(language, { month, timeZone: "UTC" }).format(Date.UTC(2000, at, 15)).toLowerCase().replace(/\.$/, ""), at + 1] as const)
    )
  )
);
const MONTH = [...MONTHS.keys()].sort((a, b) => b.length - a.length).join("|");
const TH = "(?:st|nd|rd|th)";
const DATE_TEXT = `(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{4}|(?<![\\d/])\\d{1,2}/\\d{1,2}/\\d{4}(?![\\d/])|(?:${MONTH})\\.?\\s+\\d{1,2}${TH}?,?\\s+\\d{4}|\\d{1,2}(?:\\.|${TH})?\\s+(?:of\\s+)?(?:${MONTH})\\.?,?\\s+\\d{4})`;

/** A date as a line of text writes it: ISO, `22.07.2025`, `31/12/2026`, `July 22, 2025` or `22nd July 2025`. `3/4/2026` is none: which number is the month is not said. */
function textDay(text: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return day(text);
  const dotted = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(text);
  if (dotted !== null) return iso(Number(dotted[3]), Number(dotted[2]), Number(dotted[1]));
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)?.slice(1).map(Number);
  if (slashed !== undefined) return slashed[0]! <= 12 && slashed[1]! <= 12 && slashed[0] !== slashed[1] ? undefined : iso(slashed[2]!, Math.min(slashed[0]!, slashed[1]!), Math.max(slashed[0]!, slashed[1]!));
  const words = text.toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
  const month = words.map((word) => MONTHS.get(word)).find((at) => at !== undefined);
  const [date, year] = words.filter((word) => /^\d/.test(word)).map((word) => parseInt(word, 10));
  return month === undefined || date === undefined || year === undefined ? undefined : iso(year, month, date);
}

/** Every day a text states with its year, as `YYYY-MM-DD`, in any supported language. */
export const daysIn = (text: string): string[] => [...text.matchAll(new RegExp(DATE_TEXT, "giu"))].flatMap((found) => textDay(found[1]!) ?? []);

const MONTH_YEAR = `(?<![\\p{L}])(?:${MONTH})\\.?\\s+\\d{4}(?!\\d)`;

/** Whether a text states a day, or a month and its year, in any supported language. */
export const statesDate = (text: string): boolean => new RegExp(`${DATE_TEXT}|${MONTH_YEAR}`, "iu").test(text);

const YEARLESS = `(?<![\\p{L}\\d.])(\\d{1,2}\\.\\s?\\d{1,2}\\.(?!\\s?\\d)|(?:${MONTH})\\.?\\s+\\d{1,2}(?:${TH}|(?![\\d:]|${TH}))(?!,?\\s+\\d{4})|\\d{1,2}(?:\\.|${TH})?\\s+(?:of\\s+)?(?:${MONTH})(?![\\p{L}])(?!\\.?,?\\s+\\d{4}))`;

/** `daysIn`, and every day stated with no year as the one nearest to `at`. */
export function daysNear(text: string, at: Date): string[] {
  const off = (day: string) => Math.abs(Date.parse(day) - at.getTime());
  return [...daysIn(text), ...[...text.matchAll(new RegExp(YEARLESS, "giu"))].flatMap((found) => [-1, 0, 1].flatMap((step) => textDay(`${found[1]!} ${at.getUTCFullYear() + step}`) ?? []).sort((a, b) => off(a) - off(b)).slice(0, 1))];
}

/** A text with each day it states taken out. */
export const withoutDays = (text: string): string => text.replace(new RegExp(`${DATE_TEXT}|${YEARLESS}`, "giu"), "");

/** Month names in full, as their language writes them: "may" is no month. */
const MONTH_ALONE = `(?<![\\p{L}])(?:${Object.keys(LANGUAGES).flatMap((language) => Array.from({ length: 12 }, (_, at) => new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, at, 15)))).join("|")})(?![\\p{L}])`;

/** The words before a fact with "…" for each day or month they name, and none where nothing else is said: a site was read up
 *  to a week ago, and the day may have moved since. The writer sees that one stood there, and leaves out a fact that needs it. */
function withoutWhen(before: string | undefined): string | undefined {
  const said = before?.replace(new RegExp(`${DATE_TEXT}|${YEARLESS}|${MONTH_YEAR}`, "giu"), "…").replace(new RegExp(MONTH_ALONE, "gu"), "…").replace(new RegExp(`(?<![\\p{L}\\d])\\d{1,2}(?:\\.|${TH})?\\s*(?:[-–]|to|bis)\\s*…`, "giu"), "…");
  return said !== undefined && /\p{L}/u.test(said) ? said : undefined;
}

/** The facts without any day the words before them name, and without a fact that itself points to that day ("start by then"):
 *  a page can live longer than the offer it repeats. A fact that states its own day first points to that one, and stays. */
export function withoutMovedDays(facts: readonly SourcedFact[], language: Language): SourcedFact[] {
  const pointsBack = ({ before, fact: { passage } }: SourcedFact): boolean => {
    const pointer = withoutWhen(before) === before ? null : languagePack(language).pointsToDay.exec(passage);
    const upTo = pointer === null ? "" : passage.slice(0, pointer.index + pointer[0].length);
    return upTo !== "" && withoutWhen(upTo) === upTo;
  };
  const gone = facts.filter(pointsBack);
  return withBefore(facts.filter((sourced) => !gone.includes(sourced)), (before) => !gone.some(({ fact }) => before.includes(fact.passage))).map(({ before: said, ...alone }) => {
    const before = withoutWhen(said);
    return before === undefined ? alone : { ...alone, before };
  });
}

/** When an event happened, as the claims call copied it off its page: with its year, the page's own words; with none, the
 *  day nearest the page's own. None where the page does not say it, or where it is the page's own day and the claim does
 *  not state it: a byline dates the article, never the event. */
export function eventDate(stated: string | null | undefined, page: { text: string; publishedAt?: string; readAt: string }, passage: string): string | undefined {
  const said = stated?.replace(/\s+/g, " ").trim() ?? "";
  if (said === "" || said.length > 60 || !/\d/.test(said) || !page.text.replace(/\s+/g, " ").includes(said)) return undefined;
  const day = daysNear(said, new Date(page.publishedAt ?? page.readAt))[0];
  if (day !== undefined && day === page.publishedAt && !passage.includes(said)) return undefined;
  return /(?<!\d)(?:19|20)\d{2}(?!\d)/.test(said) ? said : day;
}

/** A visible "Updated" or "Published" line in the first quarter of the page's text, in any supported language. */
function visibleDates(html: string): PageDates {
  const text = visibleText(html);
  const head = text.slice(0, Math.ceil(text.length / 4));
  const read = (words: string): string | undefined => {
    const found = new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])\\s*(?:on|am|:)?\\s*:?\\s*${DATE_TEXT}`, "iu").exec(head);
    return found?.[1] === undefined ? undefined : textDay(found[1]);
  };
  return { publishedAt: read(LANGUAGE_PACKS.map((pack) => pack.datedLines.published).join("|")), modifiedAt: read(LANGUAGE_PACKS.map((pack) => pack.datedLines.updated).join("|")) };
}

/**
 * The page's dates: the first source that states a past date wins, and names itself in `datedBy`. JSON-LD on an article
 * or web page node, then the meta tags, then a visible line, then `<time datetime>`, then a `/2025/07/22/` address, then
 * the SERP's own date for the result.
 */
export function datedOf(html: string, a: { url: string; readAt: Date; serp?: string }): PageDates {
  const root = parseMarkup(html);
  if (root === null) return {};
  const nodes = ldNodes(root).filter(typed);
  const named = (names: ReadonlySet<string>) =>
    root.querySelectorAll("meta[content]").find((meta) => names.has((meta.getAttribute("property") ?? meta.getAttribute("name") ?? meta.getAttribute("itemprop") ?? "").toLowerCase()))?.getAttribute("content");
  const path = /\/((?:19|20)\d{2})\/(\d{2})\/(\d{2})(?:\/|$)/.exec(new URL(a.url, "https://x.invalid").pathname);
  const sources: [DatedBy, () => PageDates][] = [
    ["jsonld", () => ({ publishedAt: day(nodes.find((node) => day(node.datePublished))?.datePublished), modifiedAt: day(nodes.find((node) => day(node.dateModified))?.dateModified) })],
    ["meta", () => ({ publishedAt: day(named(PUBLISHED_NAMES)), modifiedAt: day(named(MODIFIED_NAMES)) })],
    ["visible", () => visibleDates(html)],
    ["time", () => ({ publishedAt: day(root.querySelector("time[datetime]")?.getAttribute("datetime")) })],
    ["url", () => ({ publishedAt: path === null ? undefined : iso(Number(path[1]), Number(path[2]), Number(path[3])) })],
    ["serp", () => ({ publishedAt: day(a.serp) })],
  ];
  const latest = a.readAt.toISOString().slice(0, 10);
  for (const [by, read] of sources) {
    const { publishedAt, modifiedAt } = read();
    const published = publishedAt !== undefined && publishedAt <= latest ? publishedAt : undefined;
    const modified = modifiedAt !== undefined && modifiedAt < latest && (published === undefined || modifiedAt >= published) ? modifiedAt : undefined;
    if (published !== undefined || modified !== undefined) return { ...(published === undefined ? {} : { publishedAt: published }), ...(modified === undefined ? {} : { modifiedAt: modified }), datedBy: by };
  }
  return {};
}

/** Only the date fields of a page or claim, none left `undefined`. */
export function datesOf(from: ClaimDates): ClaimDates {
  const out: ClaimDates = {};
  for (const key of ["publishedAt", "modifiedAt", "datedBy", "timeliness", "ageAt", "eventOn"] as const) if (from[key] !== undefined) Object.assign(out, { [key]: from[key] });
  return out;
}

/** The one date a Sources line names (SPEC §7): the update where it falls in a later month than the publication, the
 *  publication where they are over twelve months apart, so a site-wide stamp never makes an old page read as new. */
export type SourceDate = { said: "published" | "updated"; at: string } | "undated";

/** A source's line date: `undated` where it was looked for and none counts, `null` on one read before it was looked for. */
export function sourceDate(source: ClaimDates): SourceDate | null {
  if (source.datedBy === undefined && source.timeliness === undefined) return null;
  if (source.publishedAt === undefined && source.modifiedAt !== undefined) return { said: "updated", at: source.modifiedAt };
  if (source.publishedAt === undefined) return "undated";
  const months = (at: string): number => Number(at.slice(0, 4)) * 12 + Number(at.slice(5, 7));
  const apart = source.modifiedAt === undefined ? 0 : months(source.modifiedAt) - months(source.publishedAt);
  return apart > 0 && apart <= 12 ? { said: "updated", at: source.modifiedAt! } : { said: "published", at: source.publishedAt };
}
