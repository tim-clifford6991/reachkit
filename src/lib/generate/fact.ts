// BUILD §8 hard rule 1 — the recorded fact, in one shape.
//
// "≥1 verifiable fact from the customer's own live pages, carried with its
// source URL + read date, rendered as the highlight in the draft view."
// Three places touch that record and all three have to agree about it: the
// pipeline writes it when it writes the page, the draft view states it to
// the customer before they approve, and the hosted page marks it in the
// body a stranger reads.
//
// This module is the shape, and the writer and both readers call it, so the keys cannot drift apart.
//
// **The passage is the record.** A stored value without one grounds nothing, so it reads as no
// grounding at all rather than as a grounding with nothing to mark. The address and the date are
// each allowed to be missing on their own: a source read but not recorded still marks its passage,
// and the line simply states less. Nothing here invents a date — an unparseable one is `null`,
// never epoch zero.
import type { GroundedFact } from "./rules/types";

/** A passage with what its page says just before it (`./pipeline/grounding.ts` › `wordsBefore`), as one text. */
export const inPlace = ({ before, passage }: { before?: string | undefined; passage: string }): string => (before === undefined ? passage : `${before} ${passage}`);

/** The facts whose words before them `may` be said, the rest without those words. */
export const withBefore = <T extends { fact: { url: string }; before?: string | undefined }>(facts: readonly T[], may: (before: string, url: string) => boolean): T[] =>
  facts.map((each) => (each.before === undefined || may(each.before, each.fact.url) ? each : { ...each, before: undefined }));

/**
 * The recorded fact as anything reading `drafts.grounded_fact` gets it.
 *
 * The same three members `GroundedFact` carries, with `readAt` nullable:
 * generation always knows the day it read the source, and a row read back
 * out of jsonb may not — the column is jsonb and nothing in the database
 * constrains its shape.
 */
export interface RecordedFact {
  passage: string;
  url: string;
  readAt: Date | null;
}

/**
 * What the pipeline stores. One function, so the written keys and the read
 * keys cannot be spelled differently again.
 *
 * `readAt` is an ISO string because the value is jsonb: a `Date` would be
 * serialised by whatever the driver happened to do with it.
 */
export function recordedFactValue(fact: GroundedFact): { passage: string; url: string; readAt: string } {
  return { passage: fact.passage, url: fact.url, readAt: fact.readAt.toISOString() };
}

/**
 * `drafts.grounded_fact`, read defensively — jsonb, so every member is
 * checked rather than trusted, and a value that is not an object at all is
 * simply no grounding.
 */
export function readRecordedFact(value: unknown): RecordedFact | null {
  if (typeof value !== "object" || value === null) return null;
  const { passage, url, readAt } = value as { passage?: unknown; url?: unknown; readAt?: unknown };
  if (typeof passage !== "string" || passage.trim() === "") return null;
  const read = typeof readAt === "string" ? new Date(readAt) : null;
  return { passage, url: typeof url === "string" ? url : "", readAt: read === null || Number.isNaN(read.getTime()) ? null : read };
}
