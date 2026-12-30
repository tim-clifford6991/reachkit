// Where a visitor's page stands, from its stored row alone: every screen and mail of the flow reads this one answer. Pure.
import { FREE_PAGE } from "@/lib/config/constants";
import type { FirstPage, FirstPageFailure, FirstPageStage } from "@/lib/first-page";
import type { PageRow } from "./store";

export type Refusal = Exclude<FirstPageFailure["reason"], "site_unreadable" | "day_budget_used" | "no_answer"> | "gave_up";

export type Standing =
  /** `words`: written from what the visitor told us, not from their website. */
  | { kind: "page"; page: FirstPage; words: boolean }
  | { kind: "writing"; stages: readonly FirstPageStage[]; startedAt: string }
  /** The website could not be read, is in a language we do not write in, or left nothing to write, and the visitor has not said what they sell. */
  | { kind: "ask"; because: "site_unreadable" | "other_language" | "no_question" }
  | { kind: "kept"; notBefore: string }
  | { kind: "failed"; reason: Refusal };

export function standingOf(row: PageRow): Standing {
  const { record } = row;
  if (row.state === "written" && record.page !== undefined) return { kind: "page", page: record.page, words: record.sentence !== undefined };
  if (row.state === "refused") {
    const reason = record.failure?.reason;
    return { kind: "failed", reason: reason === "no_question" || reason === "other_language" || reason === "stopped_by_check" || reason === "page_budget_used" ? reason : "gave_up" };
  }
  const because = record.failure?.reason;
  if ((because === "site_unreadable" || because === "other_language" || because === "no_question") && row.claimedAt === null) return { kind: "ask", because };
  if (record.notBefore !== undefined && row.claimedAt === null) return { kind: "kept", notBefore: record.notBefore };
  return { kind: "writing", stages: record.stages ?? [], startedAt: record.startedAt ?? row.createdAt };
}

/** The next UTC day's start, when the free budget begins again. */
export const nextDay = (now: Date): string => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

/** A stage in place of the last one of its kind, in the order each was first told. */
export function withStage(stages: readonly FirstPageStage[], stage: FirstPageStage): FirstPageStage[] {
  const kind = (each: FirstPageStage): string => ("done" in each ? each.done : each.at);
  const at = stages.findIndex((each) => kind(each) === kind(stage));
  return at < 0 ? [...stages, stage] : stages.map((each, i) => (i === at ? stage : each));
}

/** Whether a kept request surely gets its page on the day it waits for. */
export const isDated = (before: number): boolean => before < FREE_PAGE.keptDated;
