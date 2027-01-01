// src/lib/market/prompts/rate.ts — the AI mention rate and its margin (SPEC §4 and §6).
//
// The rate is answers that name or link the site over answers read, on the
// unbranded prompts: a prompt that names the site is answered about the
// site, so the two branded prompts are left out. The margin is
// Wilson's 95% interval, which stays honest at 0 of 92 where a ± would say
// "0% ± 0".
//
// Pure: no I/O.
import type { PromptKind } from "./generate";

export interface PromptSample {
  kind: PromptKind;
  named: boolean;
  linked: boolean;
}

/** The entries, oldest first, that asked the newest set: a rebuilt set carries a new restart mark, so a count never mixes two sets. */
export function newestSet<T>(entries: readonly T[], sectionOf: (entry: T) => { restartedAt?: string } | null | undefined): T[] {
  const newest = entries.filter((entry) => sectionOf(entry) != null).at(-1);
  const mark = newest === undefined ? undefined : sectionOf(newest)?.restartedAt;
  return entries.filter((entry) => sectionOf(entry)?.restartedAt === mark);
}

/** How many tracked questions a pass asked AI: its searches and its pages' own. `null` where it asked no set, never 0. */
export function questionsAsked(report: { prompts?: { asked: readonly unknown[] } | null; pageQuestions?: { rows: readonly unknown[] } | null }): number | null {
  return Array.isArray(report.prompts?.asked) ? report.prompts.asked.length + (report.pageQuestions?.rows.length ?? 0) : null;
}

interface MentionRate {
  /** Answers read. */
  samples: number;
  /** Answers that linked a page of the site. */
  linked: number;
  /** Answers that named the site without linking it. */
  named: number;
  /** 0–1. */
  rate: number;
  low: number;
  high: number;
}

const Z95 = 1.959964;

/** Wilson's score interval for `hits` of `n`, as fractions. */
export function wilson(hits: number, n: number): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = hits / n;
  const z2 = Z95 * Z95;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** The rate over the unbranded samples; `null` where none was read. */
export function rateOf(all: readonly PromptSample[]): MentionRate | null {
  const samples = all.filter((s) => s.kind !== "branded");
  if (samples.length === 0) return null;
  const linked = samples.filter((s) => s.linked).length;
  const named = samples.filter((s) => s.named && !s.linked).length;
  const hits = linked + named;
  return { samples: samples.length, linked, named, rate: hits / samples.length, ...wilson(hits, samples.length) };
}
