// SPEC §6 (2026-09-29, #1131): the same-question judgement a topic gets on its day.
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

const { judgeSameQuestion, liveAngle, SAME_QUESTION_CALL_SITE } = await import(
  "../../../src/lib/opportunities/derive/same-question"
);

// Braces: a returned mock is run by vitest as the test's cleanup.
beforeEach(() => {
  createMock.mockReset();
});

it.each([
  ["a repeat", { same: 0, stops: [] }, { same: "live", stops: [] }],
  ["none", { same: null, stops: [] }, { same: null, stops: [] }],
  ["a stopped topic", { same: null, stops: [1] }, { same: null, stops: ["stopped"] }],
  ["a stopped topic named as the repeat", { same: 1, stops: [] }, { same: null, stops: ["stopped"] }],
  ["an index not shown", { same: 99, stops: [99] }, { same: null, stops: [] }],
])("reads %s", async (_, answer, judged) => {
  createMock.mockResolvedValue(toolUseMessage(answer, 100, 20, SAME_QUESTION_CALL_SITE));
  const { ctx, sources } = fakeCost();
  expect(await judgeSameQuestion(ctx, { search: "New", topics: ["new", "live", "stopped"], live: new Set(["live"]), stopped: new Set(["stopped"]) })).toEqual(judged);
  expect(sources).toEqual([SAME_QUESTION_CALL_SITE]);
});

it("shows a live page by its title and how its body opens, or by its title alone where there is no body", () => {
  expect(liveAngle("Fix a tap", ":::answer\nTurn the **water** off [first](https://a.com).\n:::\n\n## Tools\n\nA wrench.")).toBe("Fix a tap - Turn the water off first.");
  expect(liveAngle("Fix a tap", "a ".repeat(400))).toHaveLength("Fix a tap - ".length + 359);
  expect([liveAngle("Fix a tap", ""), liveAngle("Fix a tap", undefined)]).toEqual(["Fix a tap", "Fix a tap"]);
});

it("asks nothing where there is nothing to compare", async () => {
  const { ctx, sources } = fakeCost();
  expect(await judgeSameQuestion(ctx, { search: "best seo software", topics: [] })).toEqual({ same: null, stops: [] });
  expect(sources).toEqual([]);
});
