// The six stage handles of one scan, and the log line of each transition. No word a customer reads appears here: the handles are internal.

// ── StageName, STAGES ────────────────────────────────────────────────────

/** Internal handles; every word a customer reads comes from the copy registry. */
export type StageName =
  | "reading_your_site" // own fetches: home + detected pricing page
  | "reading_access_rules" // robots.txt and the home document's reader rules
  | "reading_your_market" // profile + keyword_suggestions → market set + the 12 questions
  | "checking_your_presence" // the tracked rivals' ranked_keywords
  | "asking_the_twelve" // 12 queued organic SERPs, with their AI overviews
  | "scoring"; // drivers, score, band

/** One entry per `StageName`, in order: `satisfies Record<StageName, true>` refuses to build if the union and this list diverge, and `STAGES` derives from its keys. */
const STAGE_ORDER = {
  reading_your_site: true,
  reading_access_rules: true,
  reading_your_market: true,
  checking_your_presence: true,
  asking_the_twelve: true,
  scoring: true,
} satisfies Record<StageName, true>;

/** Exactly the six handles above, in order. */
export const STAGES: readonly StageName[] = Object.freeze(Object.keys(STAGE_ORDER) as StageName[]);

// Runtime half of the six-stage assertion, at module load.
if (STAGES.length !== 6) {
  throw new Error(`src/lib/scan/stages.ts: expected exactly 6 stages, found ${STAGES.length}.`);
}
if (new Set(STAGES).size !== STAGES.length) {
  throw new Error("src/lib/scan/stages.ts: STAGES contains a duplicate stage name.");
}

/** One line per stage transition, entry and exit only; a stage the ceilings cut off logs no exit. */
export function logStage(scanId: string, stage: StageName, done: boolean): void {
  console.log(JSON.stringify({ event: "stage_transition", scanId, stage, done }));
}
