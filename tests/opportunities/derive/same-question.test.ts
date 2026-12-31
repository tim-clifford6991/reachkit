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

const { judgeSameQuestion, liveAngle, liveAsk, SAME_QUESTION_CALL_SITE } = await import(
  "../../../src/lib/opportunities/derive/same-question"
);

// Braces: a returned mock is run by vitest as the test's cleanup.
beforeEach(() => {
  createMock.mockReset();
});

it("keeps a pair only between two different searches it was shown, in one ledgered call where they fit one", async () => {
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
        // Only a pair it was asked about is judged apart.
        apart: [{ i: at("acme for small business"), from: at("best acme") }, { i: at("acme cost"), from: at("best acme") }],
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
    alike: new Map([["acme for small business", ["best acme"]]]),
  });
  expect(judged).toEqual({ same: new Map([["acme cost", "acme pricing"]]), apart: new Map([["acme for small business", ["best acme"]]]), both: new Map(), stops: new Map(), read: new Set(["acme cost", "acme pricing", "acme for small business"]) });
  expect(sources).toEqual([SAME_QUESTION_CALL_SITE]);
});

it("asks a long pass in parts, and a part cut off once more in halves, so every search is read", async () => {
  const asks: number[] = [];
  createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
    const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; ask?: true }[] };
    const mine = topics.filter((topic) => topic.ask);
    asks.push(mine.length);
    const answer = toolUseMessage({ pairs: mine.map(({ i }) => ({ i, sameAs: 200 })), apart: [] }, 100, 20, SAME_QUESTION_CALL_SITE);
    return asks.length === 1 ? { ...answer, stop_reason: "max_tokens" } : answer;
  });
  const searches = Array.from({ length: 200 }, (_, n) => `search ${n}`);
  const { same, read } = await judgeSameQuestion(fakeCost().ctx, { searches, topics: ["the page"] });
  expect([asks, read.size, same.size]).toEqual([[160, 80, 80, 40], 200, 200]);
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

it("asks about each live page once: every one on the backfill, then only those live since the last scan, and none on a re-run", () => {
  const live = new Map([["old page", new Date("2026-12-01")], ["new page", new Date("2026-12-16")]]), at = (day: string) => new Date(`${day}T07:00:00Z`);
  // A weekend scan before the date asks none, so Monday's pass is the one backfill.
  expect(liveAsk(live, new Date("2026-12-07"), at("2026-12-13"))).toEqual({ searches: [], backfill: false });
  expect(liveAsk(live, at("2026-12-13"), at("2026-12-14"))).toEqual({ searches: ["old page", "new page"], backfill: true });
  expect(liveAsk(live, at("2026-12-14"), at("2026-12-21"))).toEqual({ searches: ["new page"], backfill: false });
  expect(liveAsk(live, at("2026-12-21"), at("2026-12-28"))).toEqual({ searches: [], backfill: false });
  expect(liveAsk(live, undefined, at("2026-12-28"))).toEqual({ searches: [], backfill: false });
});
