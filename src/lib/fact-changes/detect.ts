// A fact the business changed on its own site: code finds each page whose newer read lost a figure sentence an earlier
// read also held (a figure no two reads stated is a counter, no fact), and one small call per site and pass judges what a
// new buyer is no longer offered as it was, whether the value is gone, stated only as a former one, or bounded by a date.
// Code keeps an answer only where the newer read states its sentence word for word and a lost sentence states its values.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import type { Language, Locale } from "@/lib/locale/locales";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";

/** One stored read of one page: its words, and when they were read. */
export type PageRead = { url: string; text: string; at: Date };

/** One changed fact, as one set: the figures pages state that are no longer true, and the sentence now true. */
export interface FactChange {
  key: string;
  kind: Figure["kind"];
  /** The currency, or the counted noun's stem. */
  unit: string;
  /** The values a page states that the new sentence no longer gives as they were. */
  old: string[];
  was: string;
  now: string;
  url: string;
  readAt: string;
}

/** A page whose newer read lost a figure sentence: the lost sentences, the newer read's figure sentences, and each
 *  `kind|unit|value` the older read stated. */
export type ChangedPage = { after: PageRead; gone: { text: string; figures: Figure[] }[]; now: string[]; said: string[] };

/** One answer of the call, by the page's number in its input. */
export type Answer = { page: number; kind: Figure["kind"]; unit: string; old: readonly string[]; now: string };

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
const fold = (text: string): string => squash(text).toLowerCase();
const hash = (parts: readonly string[]): string => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);

/** A read's sentences that state a figure. */
const figureSentences = (text: string, language: Language): { text: string; figures: Figure[] }[] =>
  text.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+/)).map(squash).map((sentence) => ({ text: sentence, figures: figuresIn(sentence, language) })).filter((sentence) => sentence.figures.length > 0);

/** The pages the call reads, one an address (its newest read), by address, within 12,000 characters. */
export function changedPages(reads: readonly { before: PageRead; after: PageRead; seen: readonly string[] }[], language: Language): ChangedPage[] {
  const pages = new Map<string, ChangedPage>();
  for (const { before, after, seen } of [...reads].sort((x, y) => x.after.at.getTime() - y.after.at.getTime())) {
    const newer = figureSentences(after.text, language), kept = new Set(newer.map((sentence) => fold(sentence.text)));
    const older = figureSentences(before.text, language), said = older.flatMap((sentence) => sentence.figures.flatMap((figure) => figure.values.map((value) => `${figure.kind}|${figure.key}|${value}`)));
    const gone = older.filter((sentence) => !kept.has(fold(sentence.text)) && seen.some((text) => text.includes(fold(sentence.text))));
    if (gone.length > 0) pages.set(after.url, { after, gone, now: newer.map((sentence) => sentence.text), said });
  }
  let room = 12_000;
  return [...pages.values()].sort((x, y) => (x.after.url < y.after.url ? -1 : 1)).filter((page) => (room -= JSON.stringify([page.gone.map((s) => s.text), page.now]).length) >= 0);
}

/** The sets the call's answers make: each kept where the newer read states its sentence, a lost sentence its values, and
 *  the change is one: `now` states a figure of its kind and unit, and each old value is stated nowhere in the newer read,
 *  or stated in `now` beside a value of its unit the older read never stated (a date's bound, a former price). */
export function factChanges(siteId: string, pages: readonly ChangedPage[], answers: readonly Answer[], language: Language): FactChange[] {
  const sets = new Map<string, FactChange>();
  for (const answer of answers) {
    const page = pages[answer.page];
    if (page === undefined || answer.now.trim() === "" || !squash(page.after.text).includes(squash(answer.now))) continue;
    const mine = (figure: Figure) => figure.kind === answer.kind && figure.key === answer.unit;
    const was = page.gone.filter((sentence) => sentence.figures.some((figure) => mine(figure) && figure.values.some((value) => answer.old.includes(value))));
    const fresh = figuresIn(answer.now, language).filter(mine).flatMap((figure) => figure.values), stated = new Set(page.now.flatMap((sentence) => figuresIn(sentence, language).filter(mine).flatMap((figure) => figure.values)));
    const replaced = fresh.some((value) => !page.said.includes(`${answer.kind}|${answer.unit}|${value}`));
    const old = [...new Set(answer.old)].filter((value) => was.some((sentence) => sentence.figures.some((figure) => mine(figure) && figure.values.includes(value))) && (!stated.has(value) || (fresh.includes(value) && replaced))).sort();
    if (fresh.length === 0 || old.length === 0) continue;
    const key = hash([siteId, page.after.url, answer.kind, answer.unit, old.join("/"), hash([page.after.text])]);
    sets.set(key, { key, kind: answer.kind, unit: answer.unit, old, was: was.map((sentence) => sentence.text).join(" "), now: squash(answer.now), url: page.after.url, readAt: page.after.at.toISOString() });
  }
  return [...sets.values()];
}

const SCHEMA = z.strictObject({ changes: z.array(z.strictObject({ page: z.number().int(), kind: z.enum(["price", "count"]), unit: z.string(), old: z.array(z.string()), now: z.string() })) });

const TASK =
  "Each of `pages` is a page of this business's own site: `gone` are figure sentences an earlier read of it held and its newest read no longer does, each with the figures read in it, and `now` the newest read's figure sentences. " +
  "Give `changes`: each figure of a `gone` sentence that a new buyer is no longer offered as it was, because the newest read no longer states it, states it only as a former value (was, instead of, struck through), or bounds it by an end date beside another value. " +
  "Give its page, kind and unit and its old values exactly as listed in `figures`, and as `now` the sentence or sentences of `now` that state what a new buyer gets instead, copied word for word. " +
  "A figure added beside unchanged ones, and the same figures reworded, are no change. Give none where none changed.";

/** The pages' changes, by one `nano` call that a retried round of the same pass is served at 0¢; `null` where it failed. */
export async function askedChanges(c: CostContext, a: { siteId: string; pages: readonly ChangedPage[]; locale: Locale }): Promise<FactChange[] | null> {
  if (a.pages.length === 0) return [];
  const { llm } = await import("@/lib/llm");
  const pages = a.pages.map((page, n) => ({ page: n, gone: page.gone.map((s) => ({ sentence: s.text, figures: s.figures.map((f) => ({ kind: f.kind, unit: f.key, values: f.values })) })), now: page.now }));
  const answer = await llm(c, { site: "generate.fact_change", tier: "nano", schema: SCHEMA, instructions: ["task"], locale: a.locale, input: { task: TASK, pages } });
  return answer.kind === "unmeasured" ? null : factChanges(a.siteId, a.pages, answer.value.changes, a.locale.language);
}

/** Each page's newest read beside its last read whose words differ, with the words of the reads before that; a page read
 *  once, or empty, has no change to show. */
export function lastTwoReads(reads: readonly (PageRead & { rendered?: true })[]): { before: PageRead; after: PageRead; seen: string[] }[] {
  const byPage = new Map<string, PageRead[]>();
  const of = (read: PageRead & { rendered?: true }) => `${read.rendered === true ? "r" : "o"}|${read.url}`;
  for (const read of reads.filter((one) => one.text.trim() !== "")) byPage.set(of(read), [...(byPage.get(of(read)) ?? []), read]);
  const out: { before: PageRead; after: PageRead; seen: string[] }[] = [];
  for (const held of byPage.values()) {
    const sorted = [...held].sort((x, y) => x.at.getTime() - y.at.getTime()), after = sorted.at(-1)!;
    let at = sorted.length - 2;
    while (at >= 0 && fold(sorted[at]!.text) === fold(after.text)) at--;
    if (at >= 0) out.push({ before: sorted[at]!, after, seen: sorted.slice(0, at).map((read) => fold(read.text)) });
  }
  return out;
}
