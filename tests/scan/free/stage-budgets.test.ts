import { expect, it } from "vitest";
import { BATTERY, PHRASING_RESERVE_C, PRICE_BOOK, SELECTION } from "@/lib/config/constants";
import { affordsSeed, questionSerpReserveC } from "@/lib/scan/budgets";

const HIGH = "high" as const;
const HIGH_SERP_C = questionSerpReserveC(HIGH);

it("a pass with no questions buys a seed while the purse holds it", () => {
  const seed = PRICE_BOOK.SUGGESTIONS_COST_C;
  expect(affordsSeed({ remainingCents: seed + 0.01, selected: 0, priority: HIGH })).toBe(true);
  expect(affordsSeed({ remainingCents: seed, selected: 0, priority: HIGH })).toBe(false);
});

it("a pass short of the minimum buys a seed only while the phrasing and that many SERPs still fit after it", () => {
  const min = SELECTION.freeLadderMinQuestions;
  const floor = PRICE_BOOK.SUGGESTIONS_COST_C + PHRASING_RESERVE_C + min * HIGH_SERP_C;
  expect(affordsSeed({ remainingCents: floor + 0.01, selected: 1, priority: HIGH })).toBe(true);
  expect(affordsSeed({ remainingCents: floor, selected: 1, priority: HIGH })).toBe(false);
  // More questions than the minimum: every one of them keeps its SERP.
  expect(affordsSeed({ remainingCents: floor + 0.01, selected: min + 1, priority: HIGH })).toBe(false);
  expect(affordsSeed({ remainingCents: floor + HIGH_SERP_C + 0.01, selected: min + 1, priority: HIGH })).toBe(true);
});

it("a pass on the normal queue holds back that queue's price, half the high-priority one", () => {
  expect(questionSerpReserveC("normal")).toBeCloseTo(HIGH_SERP_C / 2);
  const between = PRICE_BOOK.SUGGESTIONS_COST_C + PHRASING_RESERVE_C + BATTERY.QUESTIONS * HIGH_SERP_C;
  expect(affordsSeed({ remainingCents: between, selected: BATTERY.QUESTIONS, priority: "normal" })).toBe(true);
  expect(affordsSeed({ remainingCents: between, selected: BATTERY.QUESTIONS, priority: HIGH })).toBe(false);
});
