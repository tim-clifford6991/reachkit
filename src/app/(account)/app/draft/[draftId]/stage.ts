// What a draft row's transitions say about the page, read once with the screen's clock, so the draft screen names
// a page exactly as This week does (owner O7).
import { needsYouOf, setAsideForStandard, setAsideOf } from "@/lib/publish/record/needs-you";
import type { Tone } from "@/ui/types";
import { DAY_STATE_COPY_KEY, DAY_STATE_TONE, STAGE_BEACON, STAGE_FILTER_COPY_KEY, STAGE_TONE, stageOf, type Stage, type State } from "../../calendar/stages";

/** A page's stage, or This week's grey *Set aside* day for one the daily re-check, or a newer standard, set aside; `null`
 *  draws no chip. */
export type DraftStage = Stage | "set_aside" | "set_aside_standard" | null;

export interface Standing {
  /** Whether §9's record shows the page in review at any point (#1180): a stopped page that never did may be
   *  edited, written again or skipped. */
  enteredReview: boolean;
  /** The stage This week names the page at; absent reads `state` through `STAGE_OF`. */
  stage?: DraftStage;
}

export function standingAtRead(row: { state: State; transitions: unknown; meta: unknown }, at: Date): Required<Standing> {
  return {
    enteredReview: Array.isArray(row.transitions) && row.transitions.some((move: { to?: unknown } | null) => move?.to === "in_review"),
    stage: setAsideOf(row) ? (setAsideForStandard(row.transitions) ? "set_aside_standard" : "set_aside") : stageOf({ state: row.state, needsYou: needsYouOf(row) }, at),
  };
}

/** Every word a chip can say, so the screen's server parent reads exactly these. */
export const STAGE_WORD_KEYS = [DAY_STATE_COPY_KEY.set_aside, ...Object.values(STAGE_FILTER_COPY_KEY)] as const;

/** The chip's word, tone and dot for a stage, in This week's words. */
export function stageChipOf(stage: Exclude<DraftStage, null>): { word: (typeof STAGE_WORD_KEYS)[number]; tone: Tone; beacon: string } {
  return stage === "set_aside" || stage === "set_aside_standard"
    ? { word: DAY_STATE_COPY_KEY.set_aside, tone: DAY_STATE_TONE.set_aside, beacon: "" }
    : { word: STAGE_FILTER_COPY_KEY[stage], tone: STAGE_TONE[stage], beacon: STAGE_BEACON[stage] };
}
