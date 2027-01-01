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

it("keeps a pair only between two different searches it was shown", async () => {
  createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
    const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; search: string; ask?: true }[] };
    const at = (search: string) => topics.find((topic) => topic.search === search)!.i;
    return toolUseMessage(
      {
        pairs: [
          { i: at("acme cost"), sameAs: at("acme pricing") },
          // Issue 1208: the model pairing a search with itself, and with an
          // index it was not shown.
          { i: at("acme pricing"), sameAs: at("acme pricing") },
          { i: at("acme for small business"), sameAs: 99 },
        ],
      },
      100,
      20,
      SAME_QUESTION_CALL_SITE
    );
  });
  const { ctx, sources } = fakeCost();
  const judged = await judgeSameQuestion(ctx, {
    searches: ["Acme cost", "acme pricing", "acme for small business"],
    topics: ["best acme"],
  });
  expect(judged).toEqual({ same: new Map([["acme cost", "acme pricing"]]), stops: new Map(), read: new Set(["acme cost", "acme pricing", "acme for small business"]) });
  expect(sources).toEqual([SAME_QUESTION_CALL_SITE]);
});

it.each([
  ["reads a pair named from the other end", [[1, 0]], [["new", "live"]], []],
  ["reads a stopped pair named from the other end", [[2, 0]], [], [["new", ["stopped"]]]],
  ["ignores a pair with neither end asked", [[1, 3]], [], []],
  ["lets a pair named as asked win over a turned one", [[0, 3], [1, 0]], [["new", "other"]], []],
])("%s", async (_, pairs, same, stops) => {
  createMock.mockResolvedValue(toolUseMessage({ pairs: pairs.map(([i, sameAs]) => ({ i, sameAs })) }, 100, 20, SAME_QUESTION_CALL_SITE));
  const judged = await judgeSameQuestion(fakeCost().ctx, { searches: ["new"], topics: ["live", "stopped", "other"], live: new Set(["live"]), stopped: new Set(["stopped"]) });
  expect([[...judged.same], [...judged.stops]]).toEqual([same, stops]);
});

it("shows a live page by its title and how its body opens, or by its title alone where there is no body", () => {
  expect(liveAngle("Fix a tap", ":::answer\nTurn the **water** off [first](https://a.com).\n:::\n\n## Tools\n\nA wrench.")).toBe("Fix a tap - Turn the water off first.");
  expect(liveAngle("Fix a tap", "a ".repeat(400))).toHaveLength("Fix a tap - ".length + 359);
  expect([liveAngle("Fix a tap", ""), liveAngle("Fix a tap", undefined)]).toEqual(["Fix a tap", "Fix a tap"]);
});

it("asks nothing where there is nothing to compare", async () => {
  const { ctx, sources } = fakeCost();
  expect((await judgeSameQuestion(ctx, { searches: ["best seo software"], topics: [] })).same.size).toBe(0);
  expect(sources).toEqual([]);
});
