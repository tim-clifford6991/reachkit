// SPEC §7 (2026-10-10, issue 1394) — the draft screen's Checks list: every
// hard rule, in plain words, as the last recorded run left it.
//
// `HardRule` (`src/lib/generate/rules/types.ts`) is the closed list the
// battery runs. `CHECKS` below is a total record over it, so a rule added
// there does not compile here until it has a sentence, and the
// headline's total is `HARD_RULES.length`.
//
// **A row states an outcome, and four exist.** `passed`: the run asked the
// rule of this page and it held. `skipped`: the run did not ask it — a rule
// about comparisons on a page that is not one — and that is never drawn or
// counted as a pass. `failed`: the run recorded it broken. `pending`: the
// never-claim check after an edit, still running. A rule with no recorded
// outcome draws no row: a draft in review must have passed the battery, but
// "it must have passed" is a deduction about a run this screen never saw.
//
// Two rules are answered live instead of from the record, as they always
// were:
//
//   `grounding`    — the recorded passage still occurs in the body as it
//                    now stands. The same question the highlight asks
//                    (`grounded.ts`), so a marked fact and this row cannot
//                    disagree. Where it does not, the grounded block says so
//                    and no row is drawn.
//   `do_not_claim` — the claim check's own state, which the badge at the
//                    head of the card already carries. It is re-run after
//                    generation, so the battery's record of it is stale.
import { NEAR_DUPLICATE_MAX } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import { HARD_RULES, type HardRule, type RecordedChecks } from "@/lib/generate/rules/types";
import type { ClaimState, KnownCheck } from "./model";

/** Every rule's sentence. Total over `HardRule`. */
export const CHECKS = Object.freeze({
  grounding: { key: "draft.checks.rule.grounding" },
  traceable_numerals: { key: "draft.checks.rule.traceable-numerals" },
  rival_claim: { key: "draft.checks.rule.rival-claim" },
  cites_market: { key: "draft.checks.rule.cites-market" },
  no_placeholder_cell: { key: "draft.checks.rule.no-placeholder-cell" },
  nothing_invented: { key: "draft.checks.rule.nothing-invented" },
  do_not_claim: { key: "draft.checks.rule.do-not-claim" },
  fit_claim: { key: "draft.checks.rule.fit-claim" },
  unsafe_markup: { key: "draft.checks.rule.unsafe-markup" },
  near_duplicate: { key: "draft.checks.rule.near-duplicate" },
  title: { key: "draft.checks.rule.title" },
  first_block_answers: { key: "draft.checks.rule.first-block-answers" },
  required_blocks: { key: "draft.checks.rule.required-blocks" },
  distinct_headings: { key: "draft.checks.rule.distinct-headings" },
  plain_prose: { key: "draft.checks.rule.plain-prose" },
  standalone_lead: { key: "draft.checks.rule.standalone-lead" },
} as const satisfies Record<HardRule, { key: CopyKey }>);

/** A merged rule's failed row says the kind that fired (`RecordedChecks.kinds`). */
const KIND_KEYS = Object.freeze({
  source: "draft.checks.rule.rival-source",
  negative: "draft.checks.rule.rival-negative",
  people: "draft.checks.rule.no-invented-people",
  testimonial: "draft.checks.rule.no-unsourced-testimonial",
  ranked: "draft.checks.rule.self-ranked",
  test: "draft.checks.rule.no-invented-test",
  provenance: "draft.checks.rule.no-invented-provenance",
  hidden: "draft.checks.rule.no-hidden-text",
  machine: "draft.checks.rule.no-machine-address",
  demo: "draft.checks.rule.no-demo-text",
  business_row: "draft.checks.rule.honest-row",
} as const satisfies Record<string, CopyKey>);
const KIND_KEY: Readonly<Record<string, (typeof KIND_KEYS)[keyof typeof KIND_KEYS]>> = KIND_KEYS;
/** Every sentence a row can say, so the screen's server parent reads exactly these. */
export const CHECK_KEYS = [
  ...Object.values(CHECKS).map((check) => check.key), ...Object.values(KIND_KEYS), "draft.checks.not-a-repeat", "draft.checks.not-a-repeat.unlinked",
] as const;

export type CheckStatus = "passed" | "skipped" | "failed" | "pending";

/** A row the list draws. */
export interface CheckRow {
  rule: HardRule;
  status: CheckStatus;
  key: (typeof CHECK_KEYS)[number];
  vars?: Record<string, string | number>;
}

/** The list, and the counts its headline states. `total` and `passed` are
 *  `null` where the run did not record which rules it asked: a count would
 *  then leave rules unaccounted for. */
export interface CheckList {
  rows: readonly CheckRow[];
  counts: { passed: number; total: number; skipped: number; failed: number; fixed: number } | null;
}

/**
 * The rows to draw, for the draft as it now stands, in `HARD_RULES` order.
 *
 * `grounded` is the *live* answer against the buffer, not the stored flag,
 * so an edit that removed the fact removes this row in the same render that
 * removes the highlight.
 */
export function checkList(a: {
  grounded: boolean;
  claim: ClaimState;
  /** The last battery, as `drafts.rule_failures` and `drafts.meta.checks`
   *  record it. `NO_CHECKS` where none is recorded for this text. */
  recorded: RecordedChecks;
  /** SPEC §7 (2026-09-20, #928): the site's known pages and the closest of
   *  them to this page. `null` for a site whose index holds none. */
  known?: KnownCheck | null;
}): CheckList {
  const rows: CheckRow[] = [];
  for (const rule of HARD_RULES) {
    const status = statusOf(rule, a);
    if (status === null) continue;
    rows.push(
      rule === "near_duplicate"
        ? { rule, status, ...nearDuplicate(status, a.known ?? null) }
        : { rule, status, key: (status === "failed" ? KIND_KEY[a.recorded.kinds?.[rule] ?? ""] : undefined) ?? CHECKS[rule].key }
    );
  }
  const count = (status: CheckStatus): number => rows.filter((row) => row.status === status).length;
  return {
    rows,
    counts:
      a.recorded.skipped === null
        ? null
        : {
            passed: count("passed"),
            total: HARD_RULES.length - (a.recorded.hidden?.length ?? 0),
            skipped: count("skipped"),
            failed: count("failed"),
            fixed: a.recorded.fixed,
          },
  };
}

function statusOf(
  rule: HardRule,
  a: { grounded: boolean; claim: ClaimState; recorded: RecordedChecks }
): CheckStatus | null {
  if (rule === "grounding") return a.grounded ? "passed" : null;
  if (rule === "do_not_claim") {
    // Demo text is recorded by the battery alone: the claim check reads only the customer's list.
    if (a.recorded.kinds?.do_not_claim === "demo") return "failed";
    if (a.claim.state === "passed") return "passed";
    if (a.claim.state === "nothing_to_check") return "skipped";
    return a.claim.state === "outstanding" ? "pending" : "failed";
  }
  if (a.recorded.passed.includes(rule)) return "passed";
  if (a.recorded.failed.includes(rule)) return "failed";
  return a.recorded.skipped?.includes(rule) === true ? "skipped" : null;
}

/**
 * The near-duplicate row, as full as the facts allow (#928).
 *
 * A pass on a site whose index holds pages names what it was checked
 * against and the closest of them — linked from this page, or not: a post
 * still unpublished, a page on a host we do not link to. Otherwise the row
 * states the rule and its ceiling, read from `NEAR_DUPLICATE_MAX`.
 */
function nearDuplicate(status: CheckStatus, known: KnownCheck | null): Pick<CheckRow, "key" | "vars"> {
  if (status !== "passed" || known === null || known.pages === 0 || known.closest === null) {
    return { key: CHECKS.near_duplicate.key, vars: { percent: Math.round(NEAR_DUPLICATE_MAX * 100) } };
  }
  return {
    key: known.closest.linked ? "draft.checks.not-a-repeat" : "draft.checks.not-a-repeat.unlinked",
    vars: { n: known.pages, title: known.closest.title },
  };
}
