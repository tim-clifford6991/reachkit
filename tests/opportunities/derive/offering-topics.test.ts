// A short site is offered its buyers' problem searches before the comparisons `max` would otherwise keep.
import { describe, expect, it } from "vitest";
import type { MarketConclusion } from "../../../src/lib/market/infer/types";
import { proposedTopics } from "../../../src/lib/opportunities/derive/topics";
import { defaultReport } from "../fixtures";

const market: MarketConclusion = { buyer: "homeowners", job: "", category: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [] };

describe("a short site's written problems are offered before the comparisons", () => {
  const problems = ["how to fix a leaking tap", "why is my boiler pressure low", "how to unblock a sink", "how often to service a boiler"];
  const comparisons = ["rival one vs rival two", "rival three vs rival four", "rival five vs rival six"].map((query) => ({ query, rival: "rival.example" }));
  const proposed = (short?: boolean) =>
    proposedTopics({ report: defaultReport(), market, taken: [], ownRanked: 0, max: problems.length, comparisons, written: problems, ...(short === undefined ? {} : { short }) });

  it("with `max` set to cut, a short site keeps every written problem", () => {
    expect(proposed(true).map((topic) => topic.query)).toEqual(problems);
  });

  it("a full site keeps today's order, where `max` cuts problems first", () => {
    expect(proposed(false)).toEqual(proposed());
    expect(proposed(false).filter((topic) => problems.includes(topic.query)).length).toBeLessThan(problems.length);
  });
});
