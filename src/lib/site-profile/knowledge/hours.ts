// SPEC §0 "Knowledge base" — the opening hours a page sets as rows, or gives in its structured data. A row is no
// sentence, so no passage carries it. Pure and free: each row keeps its days, its times and the label it stands under.
import type { HTMLElement } from "node-html-parser";
import { KNOWLEDGE_BASE } from "@/lib/config/constants";
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";

const LINE_CHARS = 120, LABEL_CHARS = 60, LABEL_WORDS = 4;
/** One item stays inside what a prompt carries of one, so no day is cut off its end. */
const ITEM_CHARS = 200;

const TO = "\\s*(?:[-–—]|to|until|till|bis)\\s*";
const MARK = "(?:\\s*(?:[ap]\\.?m\\b\\.?|uhr\\b))";
const CLOCK = "(?:[01]?\\d|2[0-4])(?:[:.][0-5]\\d)?";
const RANGE = new RegExp(`(?<![\\d.,:/£$€])(${CLOCK}${MARK}?)${TO}(${CLOCK}${MARK}?)(?![\\d%/])`, "giu");
/** "5" and "9" may be anything; "5 pm" and "17:00" are times. */
const IS_TIME = new RegExp(`[:.]\\d\\d|${MARK}`, "iu");
const JOINERS = /(?<!\p{L})(?:to|through|thru|and|on|from|bis|und|von|am)(?!\p{L})|[\s\p{P}|]+/giu;

interface Row { days: boolean; times: boolean; label: string }

/** What a line holds once its days and its times are taken out of it. */
function rowOf(line: string, language: Language): Row | null {
  if (line.length > LINE_CHARS) return null;
  const { days, closed } = languagePack(language).hours;
  let sure = false, times = false;
  const word = (words: string): RegExp => new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, "giu");
  const untimed = line
    .replace(RANGE, (range) => ((times = true), (sure ||= IS_TIME.test(range)), " "))
    .replace(word(closed), () => ((times = sure = true), " "));
  const label = untimed.replace(word(days), " ");
  const rest = label.replace(JOINERS, " ").trim();
  // A date is an event's or a holiday's, and many words are a sentence, which the passages read.
  if (/\d/.test(rest) || rest.split(" ").length > LABEL_WORDS || (times && !sure && rest !== "")) return null;
  return { days: label !== untimed, times, label: rest };
}

/** A short line over the rows that names them: no sentence, no address, no row of its own. */
function labelOf(line: string | undefined): string {
  const label = (line ?? "").replace(/:$/, "").trim();
  return label === "" || label.length > LABEL_CHARS || /\d|[.!?,]$/.test(label) ? "" : label;
}

/** Rows under one label as few items as hold them. */
function itemsOf(label: string, rows: readonly string[]): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last !== undefined && last.length + row.length + 2 <= ITEM_CHARS) out[out.length - 1] = `${last}; ${row}`;
    else out.push(label === "" ? row : `${label}: ${row}`);
  }
  return out;
}

/** The hours a page's text sets as rows: days and times on one line, or days on one and their times on the next. */
export function hoursInText(text: string, language: Language = "en"): string[] {
  // Two table cells with no space between them are read apart ("Monday9:00", "MondayClosed").
  const lines = text.split("\n").map((line) => line.replace(/(?<=\p{Ll})(?=\p{Lu}|\d)/gu, " ").replace(/\s+/g, " ").trim());
  const out: string[] = [];
  let label = "", run: string[] = [];
  const close = (): void => {
    out.push(...itemsOf(label, run));
    run = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!, row = rowOf(line, language);
    let said: string | null = row?.days === true && row.times ? line : null;
    const labelled = row !== null && row.label !== "";
    const over = labelOf(lines[i - 1]);
    if (row?.days === true && !row.times && !labelled) {
      const times: string[] = [];
      for (let next = rowOf(lines[i + 1] ?? "", language); next !== null && next.times && !next.days && next.label === ""; next = rowOf(lines[i + 1] ?? "", language)) times.push(lines[++i]!);
      if (times.length > 0) said = `${line.replace(/:$/, "")} ${times.join(", ")}`;
    }
    if (said === null) close();
    else if (labelled) {
      // A row with its own label stands alone.
      close();
      out.push(said);
    } else {
      if (run.length === 0) label = over;
      run.push(said);
    }
  }
  close();
  return [...new Set(out)].slice(0, KNOWLEDGE_BASE.PAGE_ITEMS);
}

const DAYS: Readonly<Record<string, string>> = { mo: "Monday", tu: "Tuesday", we: "Wednesday", th: "Thursday", fr: "Friday", sa: "Saturday", su: "Sunday" };
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const textOf = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** "Mo-Fr 09:00-17:00, Sa 10:00-14:00", as rows with their days in full. */
const shorthand = (value: string): string[] =>
  value
    .split(/[,;]\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)[^,;]*\d)/)
    .filter((row) => /\d:\d\d\s*-\s*\d/.test(row) && !/\b00:00\s*-\s*00:00\b/.test(row))
    .map((row) => row.trim().replace(/\b(?:Mo|Tu|We|Th|Fr|Sa|Su)\b/g, (day) => DAYS[day.toLowerCase()]!));

/** One `OpeningHoursSpecification` as a row; none for a dated one, which is a holiday's, or one that never opens. */
function specified(value: unknown): string[] {
  const spec = (value ?? {}) as Record<string, unknown>;
  const [opens, closes] = [textOf(spec.opens), textOf(spec.closes)].map((time) => /^\d\d?:\d\d/.exec(time)?.[0]);
  const days = listOf(spec.dayOfWeek).flatMap((day) => DAYS[textOf(day).replace(/^.*\//, "").slice(0, 2).toLowerCase()] ?? []);
  if (days.length === 0 || opens === undefined || closes === undefined || opens === closes || spec.validFrom !== undefined || spec.validThrough !== undefined) return [];
  return [`${days.join(", ")} ${opens === "00:00" && closes === "23:59" ? "open 24 hours" : `${opens}–${closes}`}`];
}

function schemaHours(value: unknown, out: string[]): void {
  if (Array.isArray(value)) return value.forEach((entry) => schemaHours(entry, out));
  if (typeof value !== "object" || value === null) return;
  const node = value as Record<string, unknown>;
  const rows = [...listOf(node.openingHours).flatMap((hours) => shorthand(textOf(hours))), ...listOf(node.openingHoursSpecification).flatMap(specified)];
  // Two branches of one name are told apart by their towns.
  const town = textOf((node.address as Record<string, unknown> | null | undefined)?.addressLocality);
  out.push(...itemsOf([textOf(node.name), town].filter((part) => part !== "").join(", "), rows));
  for (const child of Object.values(node)) schemaHours(child, out);
}

/** The hours a document's structured data gives, each under the name of the place that keeps them. */
export function hoursInMarkup(root: HTMLElement): string[] {
  const out: string[] = [];
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      schemaHours(JSON.parse(script.rawText), out);
    } catch {
      // A schema that is not JSON says nothing.
    }
  }
  const marked = root.querySelectorAll("[itemprop=openingHours]").flatMap((element) => shorthand(element.getAttribute("content") ?? element.getAttribute("datetime") ?? ""));
  return [...new Set([...out, ...itemsOf("", marked)])].slice(0, KNOWLEDGE_BASE.PAGE_ITEMS);
}
