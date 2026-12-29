// SPEC §6 (2026-09-29, #1131): the one same-question judgement a pass makes.
import "../env";
import { beforeEach, expect, it, vi } from "vitest";
import { fakeCost } from "../cost";
import { toolUseMessage } from "../../llm/fixtures";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: createMock };
  },
}));

const { judgeSameQuestion, liveAsk, SAME_QUESTION_CALL_SITE } = await import(
  "../../../src/lib/opportunities/derive/same-question"
);

// Braces: a returned mock is run by vitest as the test's cleanup.
beforeEach(() => {
  createMock.mockReset();
});

it("reads each pair's own verdict in one ledgered call, and none for a pair the answer left out", async () => {
  createMock.mockResolvedValue(toolUseMessage({ verdicts: "1y 3n 9y" }, 100, 20, SAME_QUESTION_CALL_SITE));
  const { ctx, sources } = fakeCost();
  // Numbered as shown, by the first search of each pair.
  const pairs = [["acme cost", "acme pricing"], ["best acme", "acme"], ["acme cost", "acme"]] as const;
  expect(await judgeSameQuestion(ctx, { pairs })).toEqual([true, false, undefined]);
  expect(sources).toEqual([SAME_QUESTION_CALL_SITE]);
});

it("asks nothing where there is nothing to compare", async () => {
  const { ctx, sources } = fakeCost();
  expect(await judgeSameQuestion(ctx, { pairs: [] })).toEqual([]);
  expect(sources).toEqual([]);
});

it("asks about each live page once: every one on the backfill, then only those live since the last scan, and none on a re-run", () => {
  const live = new Map([["old page", new Date("2026-12-01")], ["new page", new Date("2026-12-16")]]), at = (day: string) => new Date(`${day}T07:00:00Z`);
  // A weekend scan before the date asks none, so Monday's pass is the one backfill.
  expect(liveAsk(live, new Date("2026-12-07"), at("2026-12-13"))).toEqual({ searches: [], backfill: false });
  expect(liveAsk(live, at("2026-12-13"), at("2026-12-14"))).toEqual({ searches: ["old page", "new page"], backfill: true });
  expect(liveAsk(live, at("2026-12-14"), at("2026-12-21"))).toEqual({ searches: ["new page"], backfill: false });
  expect(liveAsk(live, at("2026-12-21"), at("2026-12-28"))).toEqual({ searches: [], backfill: false });
  expect(liveAsk(live, undefined, at("2026-12-28"))).toEqual({ searches: [], backfill: false });
});
