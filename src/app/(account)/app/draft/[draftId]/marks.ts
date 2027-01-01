// SPEC §7 — "A sentence that breaks a hard rule or matches the never-claim list is marked where it
// stands as it is typed."
//
// **It implements no rule.** Every verdict is `@/lib/generate/rules`' own function, called as the battery calls it, and the
// never-claim half is `literalClaimMatch`: the mark a founder sees while typing and the verdict that holds the page cannot be
// two opinions about the same words. A rule that needs what this screen does not hold (the source page's text, a model, the
// site's menu lines) is the save's alone, and the held notice names its sentence (`HeldAlert.tsx`).
//
// **Where a break is placed.** By the value it names, widened to the sentence holding it; else by asking the rule again, block
// by block; else nowhere, as a rule about the page rather than a sentence has no span to guess.
"use client";

import { literalClaimMatch } from "@/lib/generate/claims/literal";
import { checkFirstBlockAnswers, checkTraceableNumerals, type BriefRuleInputs } from "@/lib/generate/rules/brief";
import { checkHiddenText, checkMachineAddress } from "@/lib/generate/rules/hidden";
import { checkUnsourcedTestimonial } from "@/lib/generate/rules/people";
import { checkRivalSource, outsideSources } from "@/lib/generate/rules/rivals";
import { renderOf, sourceBlocksOf, withoutLaid, withoutReferenceLists, type SourceBlock } from "@/lib/generate/rules/text";
import { warnsOnly, type HardRule, type RuleFailure } from "@/lib/generate/rules/types";

/** Every site-scoped fact the live rules read, and no more: all of them are already on this screen. */
export interface MarkInputs {
  /** The customer's own never-claim list, word for word as they recorded it. */
  doNotClaim: readonly string[];
  rivals: readonly string[];
  /** The business as its pages name it; absent where the site could not be read. */
  business?: { readonly businessName: string | null; readonly domain: string } | undefined;
  /** What the brief handed the writer — rules 8–12 read nothing else. */
  brief: BriefRuleInputs;
}

/**
 * The rules this file can decide, and the sentence each speaks.
 *
 * A total record over the subset, so a rule added to `marks.ts` with no
 * sentence is a compile error rather than a mark that underlines a
 * sentence and says nothing about why.
 */
export const BREAK_COPY_KEY = Object.freeze({
  // Only its quoted-testimonial half runs here: the source page's text is not on this screen.
  grounding: "draft.editor.break.no-unsourced-testimonial",
  rival_claim: "draft.editor.break.rival-source",
  unsafe_markup: "draft.editor.break.no-hidden-text",
  traceable_numerals: "draft.editor.break.traceable-numerals",
  first_block_answers: "draft.editor.break.first-block-answers",
  do_not_claim: "draft.editor.break.do-not-claim",
} as const satisfies Readonly<Partial<Record<HardRule, string>>>);

/** A merged rule's break says the kind that fired (`detail.kind`). */
const KIND_BREAK_KEYS = Object.freeze({
  testimonial: "draft.editor.break.no-unsourced-testimonial",
  hidden: "draft.editor.break.no-hidden-text",
  machine: "draft.editor.break.no-machine-address",
} as const);
const KIND_BREAK_KEY: Readonly<Record<string, (typeof KIND_BREAK_KEYS)[keyof typeof KIND_BREAK_KEYS]>> = KIND_BREAK_KEYS;

/** The rules the editor decides live. Its members are exactly the keys
 *  above, so the two cannot drift. */
export type LiveRule = keyof typeof BREAK_COPY_KEY;

/** One rule this text breaks, and where it stands. */
export interface Break {
  rule: LiveRule;
  /** What the break says: the rule's sentence, or its kind's. */
  key: (typeof BREAK_COPY_KEY)[LiveRule] | (typeof KIND_BREAK_KEYS)[keyof typeof KIND_BREAK_KEYS];
  /** The span in the Markdown. `from === to === 0` is a rule that speaks
   *  for the page rather than for a sentence. */
  from: number;
  to: number;
  /** The customer's own recorded words, where the rule named them — the
   *  never-claim entry it matched. Never anything this product wrote. */
  entry?: string;
  /** The numeral as it appears in the draft, where the rule named one. */
  figure?: string;
  /** Whether it only warns and holds nothing (`warnsOnly`). */
  warns: boolean;
}

/** Whether a break points at a span a reader can be shown. */
export function isPlaced(found: Break): boolean {
  return found.to > found.from;
}

/** What a heading, a list item or a quotation opens with, which is not its words. */
const BLOCK_MARK = /^[ \t]*(?:#{1,6}|[-*+]|\d+[.)]|>)[ \t]+/;

/** The sentence holding `at`, inside its own block: `SENTENCE_END_RE`'s rule (`rules/text.ts`), walked outward from the
 *  offset. A block with no full stop is its own end. */
function sentenceAround(source: string, at: number, length: number, block: SourceBlock): { from: number; to: number } {
  let from = Math.min(at, block.from + (BLOCK_MARK.exec(block.raw)?.[0].length ?? 0));
  for (let i = at - 1; i > from; i--) {
    if (/[.!?]/.test(source[i - 1] ?? "") && /\s/.test(source[i] ?? "")) {
      from = i;
      break;
    }
  }
  let to = block.to;
  for (let i = at + length; i < block.to; i++) {
    if (/[.!?]/.test(source[i - 1] ?? "") && /\s/.test(source[i] ?? "")) {
      to = i;
      break;
    }
  }
  while (from < to && /\s/.test(source[from] ?? "")) from += 1;
  while (to > from && /\s/.test(source[to - 1] ?? "")) to -= 1;
  return { from, to };
}

/**
 * Where a value the rule named stands in the source, widened to its
 * sentence — or `null` where it does not stand there literally.
 *
 * The search is made on the Markdown and then, failing that, block by block
 * on the words a reader meets: a never-claim entry the customer recorded
 * plainly may be typed with emphasis inside it (`free **forever**`), and
 * the rule matched the reader's words, so the mark has to be able to find
 * them there too. Where the reader's words are the only place it occurs the
 * whole block is marked, because a rendered offset is not a source offset
 * and mapping one to the other is a guess.
 */
function placeValue(markdown: string, value: string): { from: number; to: number } | null {
  const needle = value.trim();
  if (needle.length === 0) return null;

  const direct = markdown.toLocaleLowerCase("en-US").indexOf(needle.toLocaleLowerCase("en-US"));
  const blocks = sourceBlocksOf(markdown);
  const holding = blocks.find((block) => direct >= block.from && direct < block.to);
  if (holding !== undefined) return sentenceAround(markdown, direct, needle.length, holding);

  const wanted = needle.replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  for (const block of blocks) {
    const read = renderOf(block.raw).replace(/\s+/g, " ").toLocaleLowerCase("en-US");
    if (read.includes(wanted)) return { from: block.from, to: block.to };
  }
  return null;
}

/** A rule this product places by asking the rule itself about one block at
 *  a time — every member's own implementation iterates `blocksOf`, so a
 *  block it reports in isolation is a block it reported in the whole. */
const BLOCK_SCOPED: Readonly<Record<string, (markdown: string) => RuleFailure | null>> =
  Object.freeze({
    hidden: (markdown) => checkHiddenText({ markdown }),
    machine: (markdown) => checkMachineAddress({ rendered: renderOf(markdown) }),
    testimonial: (markdown) => checkUnsourcedTestimonial({ markdown }),
  });

/** The first block the rule, or its kind, still reports when handed that block alone. */
function placeByAsking(markdown: string, rule: string, inputs: MarkInputs): { from: number; to: number } | null {
  const ask = BLOCK_SCOPED[rule] ?? askWithInputs(rule, inputs);
  if (ask === undefined) return null;
  for (const block of sourceBlocksOf(markdown)) {
    if (ask(block.raw) !== null) return { from: block.from, to: block.to };
  }
  return null;
}

/** The block-scoped rules that need a site fact as well as the text. Kept
 *  apart from the table above only because they close over `inputs`. */
function askWithInputs(
  rule: string,
  inputs: MarkInputs
): ((markdown: string) => RuleFailure | null) | undefined {
  if (rule === "traceable_numerals") {
    // Reached only where the value search failed — a numeral the rule
    // named but that is not in the source as written.
    return (markdown) => checkTraceableNumerals({ markdown, brief: inputs.brief });
  }
  return undefined;
}

/**
 * Every rule the text as it now stands breaks, placed.
 *
 * Pure, and deliberately: it takes the buffer and the facts, and it reads
 * nothing else — so the editor can run it on a pause, the tests can run it
 * with no DOM, and the answer is the same in both.
 */
export function liveBreaks(source: string, inputs: MarkInputs): Break[] {
  // The sources list and the site's own counts are not the page's own words: blanked, with every offset kept, exactly as the
  // battery reads the page.
  const body = withoutLaid(withoutReferenceLists(source), inputs.brief.answerCounts);
  const rendered = renderOf(body);

  const failures: RuleFailure[] = [];
  const push = (failure: RuleFailure | null): void => {
    if (failure !== null) failures.push(failure);
  };

  // The battery's own order (`HARD_RULES`), so a break list reads the way a recorded failure list reads.
  push(checkUnsourcedTestimonial({ markdown: body }));
  push(checkRivalSource({ markdown: body, rivals: inputs.rivals, sources: outsideSources(inputs.brief), own: inputs.business && { ...inputs.business, facts: inputs.brief.facts }, language: inputs.brief.language }));
  push(checkHiddenText({ markdown: body }) ?? checkMachineAddress({ rendered }));
  // The rule that reads the brief's **passages** runs only where the brief
  // was recorded. Empty is "not recorded", never "no facts": against an
  // empty list `checkTraceableNumerals` reports every figure on the page,
  // so a draft written before `meta.factsUsed` existed would be underlined
  // end to end for saying what it was told to say. The save still runs it,
  // against the set the brief actually chose.
  if (inputs.brief.facts.length > 0) {
    push(checkTraceableNumerals({ markdown: body, brief: inputs.brief }));
  }
  push(checkFirstBlockAnswers({ markdown: body }));

  const breaks = failures.map((failure) => place(body, failure, inputs));

  // §8's fourth rule, string half. Last, as the battery runs it last.
  const matched = literalClaimMatch(body, inputs.doNotClaim);
  if (matched !== null) {
    const at = placeValue(body, matched);
    breaks.push({ rule: "do_not_claim", key: BREAK_COPY_KEY.do_not_claim, entry: matched, warns: false, from: at?.from ?? 0, to: at?.to ?? 0 });
  }
  return breaks;
}

/** One failure, given a span. */
function place(markdown: string, failure: RuleFailure, inputs: MarkInputs): Break {
  const figure =
    failure.detail !== undefined && "figure" in failure.detail ? failure.detail.figure : undefined;
  const kind = failure.detail !== undefined && "kind" in failure.detail ? failure.detail.kind : undefined;

  const at =
    figure !== undefined
      ? placeValue(markdown, figure)
      : failure.rule === "first_block_answers"
        ? // Its own subject, by definition: "the first block that is not a
          // heading" is what the rule looks at and is where the break is.
          (sourceBlocksOf(markdown).find((block) => !/^[ \t]*#{1,6}[ \t]+/.test(block.raw)) ?? null)
        : placeByAsking(markdown, kind ?? failure.rule, inputs);
  const rule = failure.rule as LiveRule;
  return { rule, key: KIND_BREAK_KEY[kind ?? ""] ?? BREAK_COPY_KEY[rule], figure, warns: warnsOnly(rule, kind), from: at?.from ?? 0, to: at?.to ?? 0 };
}
