// A fact the business changed on its own site: each figure-bearing sentence of a page's older read that its newer read
// no longer holds, paired with the newer sentence sharing at least half the words of the shorter, kept where a price's
// or a count's value, currency or unit moved, or one was added or removed. The same figures reworded are no change.
// Pure: no I/O, no clock, no model call.
import { createHash } from "node:crypto";
import type { Language } from "@/lib/locale/locales";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { topicWords } from "@/lib/opportunities/intent";
import { sameTopic } from "@/lib/scan/weekly/market-changes";

/** One stored read of one page: its words, and when they were read. */
export interface PageRead {
  url: string;
  text: string;
  at: Date;
}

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

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
const fold = (text: string): string => squash(text).toLowerCase();
const tag = (figure: Pick<Figure, "kind" | "key" | "values">): string => `${figure.kind}|${figure.key}|${figure.values.join("/")}`;

/** A read's sentences that state a figure. */
function figureSentences(text: string, language: Language): { text: string; figures: Figure[] }[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map(squash)
    .map((sentence) => ({ text: sentence, figures: figuresIn(sentence, language) }))
    .filter((sentence) => sentence.figures.length > 0);
}

/** Where the older read and the newer read of one page state a figure differently. */
export function changesIn(before: PageRead, after: PageRead, language: Language): Omit<FactChange, "key">[] {
  const older = figureSentences(before.text, language), newer = figureSentences(after.text, language);
  const kept = new Set(newer.map((sentence) => fold(sentence.text)));
  const added = newer.filter((sentence) => !older.some((was) => fold(was.text) === fold(sentence.text)));
  // A value is gone only where the whole new read no longer states it.
  const stated = new Set(newer.flatMap((sentence) => sentence.figures.flatMap((figure) => figure.values.map((value) => tag({ ...figure, values: [value] })))));
  const out: Omit<FactChange, "key">[] = [];
  for (const was of older.filter((sentence) => !kept.has(fold(sentence.text)))) {
    const words = topicWords(was.text);
    const now = added.find((sentence) => sameTopic(words, topicWords(sentence.text)));
    if (now === undefined) continue;
    for (const unit of new Set(was.figures.map((figure) => `${figure.kind}|${figure.key}`))) {
      const of = (sentence: { figures: Figure[] }) => sentence.figures.filter((figure) => `${figure.kind}|${figure.key}` === unit);
      const oldValues = [...new Set(of(was).flatMap((figure) => figure.values))], newValues = new Set(of(now).flatMap((figure) => figure.values));
      if (oldValues.length === newValues.size && oldValues.every((value) => newValues.has(value))) continue;
      const gone = oldValues.filter((value) => !newValues.has(value) && !stated.has(`${unit}|${value}`));
      // A figure kept beside a new one (one price becoming two) still states only part of what is now true.
      const old = gone.length > 0 ? gone : newValues.size > oldValues.length ? oldValues : [];
      if (old.length === 0) continue;
      const [kind, key] = unit.split("|") as [Figure["kind"], string];
      out.push({ kind, unit: key, old, was: was.text, now: now.text, url: after.url, readAt: after.at.toISOString() });
    }
  }
  return out;
}

/** The week's sets: one per fact, however many of the site's pages state the new sentence, from the first by address. */
export function factChanges(siteId: string, reads: readonly { before: PageRead; after: PageRead }[], language: Language): FactChange[] {
  const sets = new Map<string, FactChange>();
  for (const pair of [...reads].sort((x, y) => (x.after.url < y.after.url ? -1 : x.after.url > y.after.url ? 1 : 0))) {
    for (const change of changesIn(pair.before, pair.after, language)) {
      const key = createHash("sha256").update([siteId, change.kind, change.unit, change.old.join("/"), fold(change.now)].join("|")).digest("hex").slice(0, 32);
      if (!sets.has(key)) sets.set(key, { key, ...change });
    }
  }
  return [...sets.values()];
}

/** Each page's newest read beside its last read whose words differ; a page read once, or empty, has no change to show. */
export function lastTwoReads(reads: readonly (PageRead & { rendered?: true })[]): { before: PageRead; after: PageRead }[] {
  const byPage = new Map<string, PageRead[]>();
  for (const read of reads) {
    if (read.text.trim() === "") continue;
    const at = `${read.rendered === true ? "r" : "o"}|${read.url}`;
    byPage.set(at, [...(byPage.get(at) ?? []), read]);
  }
  const out: { before: PageRead; after: PageRead }[] = [];
  for (const held of byPage.values()) {
    const sorted = [...held].sort((x, y) => x.at.getTime() - y.at.getTime()), after = sorted.at(-1)!;
    const before = sorted.slice(0, -1).reverse().find((read) => fold(read.text) !== fold(after.text));
    if (before !== undefined) out.push({ before, after });
  }
  return out;
}
