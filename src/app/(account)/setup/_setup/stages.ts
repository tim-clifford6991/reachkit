// SPEC §5 — the five steps a customer watches, over the engine's six stages and the first draft.
//
// Steps one and three hold several stages each: reading the site, its access rules and the market are
// one step to the customer, and so are asking the twelve and scoring them. `asking_the_twelve` is the
// longest stretch of a pass, so it must not be drawn as *Comparing you with competitors*.
// The last step holds no stage: the draft is checked as it is written, so it is ticked once the page is.
import type { CopyKey } from "@/lib/presentation/copy";
import type { StageName } from "@/lib/scan/stages";
import type { OnboardingStage } from "@/lib/scan/deep/progress";

/** The five rows, in their order. */
export const DRAWN_ROWS = [
  "measuring_your_market",
  "sizing_your_rivals",
  "finding_pages",
  "writing_your_first_page",
  "checking_it",
] as const;

export type DrawnRow = (typeof DRAWN_ROWS)[number];

/** One copy key per drawn row. */
export const ROW_COPY_KEY = Object.freeze({
  measuring_your_market: "setup.waiting.stage.measuring-your-market",
  sizing_your_rivals: "setup.waiting.stage.sizing-your-rivals",
  finding_pages: "setup.waiting.stage.finding-pages",
  writing_your_first_page: "setup.waiting.stage.writing-your-first-page",
  checking_it: "setup.waiting.stage.checking-it",
} as const satisfies Record<DrawnRow, CopyKey>);

/** Which engine stages each row holds, in the engine's order. */
const ROW_STAGES: Readonly<Record<DrawnRow, readonly OnboardingStage[]>> = {
  measuring_your_market: ["reading_your_site", "reading_access_rules", "reading_your_market"],
  sizing_your_rivals: ["checking_your_presence"],
  finding_pages: ["asking_the_twelve", "scoring"],
  writing_your_first_page: ["writing_first_draft"],
  checking_it: [],
};

/** How many rows are done while `stage` runs, so the row at that index is the one under way. */
export function rowsDoneAt(stage: OnboardingStage): number {
  return Math.max(0, DRAWN_ROWS.findIndex((row) => ROW_STAGES[row].includes(stage)));
}

/** The row under way with `done` rows ticked; the last one once all are. */
export function rowUnderWay(done: number): DrawnRow {
  return DRAWN_ROWS[Math.min(done, DRAWN_ROWS.length - 1)]!;
}

/** When the row under way began, where the pass recorded it. */
export function rowBegan(done: number, enteredAt: Readonly<Partial<Record<StageName, string>>>): string | null {
  const times = enteredAt as Readonly<Record<string, string | undefined>>;
  return ROW_STAGES[rowUnderWay(done)].map((stage) => times[stage]).find((at) => at !== undefined) ?? null;
}
