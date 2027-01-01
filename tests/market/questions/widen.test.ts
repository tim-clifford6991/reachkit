// A thin market is widened to searches a small site can win, and never off its subject.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "../../../src/lib/market/questions/profile.ts";
import type { SuggestionRow } from "../../../src/lib/market/questions/market-set.ts";
import { passesRelevanceGuard, selectTwelve } from "../../../src/lib/market/questions/select.ts";
import { qualifyingDemand } from "../../../src/lib/opportunities/winnability/bars.ts";
import { headTermOf, seedLadder, selectWidened } from "../../../src/lib/market/questions/widen.ts";

const FIXTURE = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures/market-set.json"), "utf8")
) as { profile: Profile; market: SuggestionRow[] };
const PROFILE = FIXTURE.profile;
/** An established site: 30,000 ranked keywords and a proven search of 30,000 put both ceilings far above every fixture
 *  search, so these suites read selection's other rules alone. */
const OWN_RANKED = 30_000;
const PROVEN = { volume: 30_000, count: 0 };

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("the seed ladder", () => {
  it("a category that opens 'X and …' takes its head term from the noun phrase at its end (issue 836)", () => {
    expect(headTermOf("SEO and content marketing software")).toBe("content marketing software");
    expect(headTermOf("SEO and marketing software")).toBe("marketing software");
    expect(headTermOf("SEO and software")).toBeNull();
    expect(seedLadder({ ...PROFILE, vocabulary: ["seo"] }, "SEO and content marketing software")).toEqual([
      "SEO and content marketing software",
      "content marketing software",
      "seo",
    ]);
  });
});

describe("widening under the demand ceiling (issue 830)", () => {
  it("a head term a small site cannot win takes no slot, so widening keeps reading until right-sized searches fill it", () => {
    const eleven = selectTwelve({ profile: PROFILE, ownRanked: OWN_RANKED, proven: PROVEN, market: FIXTURE.market })
      .filter((s) => s.volume <= qualifyingDemand(0))
      .map((s) => ({ keyword: s.keyword, volume: s.volume }));
    const suggestions = [...eleven, { keyword: "user onboarding software", volume: 22_000 }];

    const selected = selectWidened({
      profile: PROFILE,
      ownRanked: 3,
      proven: { volume: 0, count: 0 },
      suggestions,
      pool: [{ keyword: "onboarding tooltip", volume: 20, rival: null }],
    });

    expect(selected.map((s) => s.keyword)).not.toContain("user onboarding software");
    expect(selected.map((s) => s.keyword)).toContain("onboarding tooltip");
    for (const search of selected) expect(search.volume).toBeLessThanOrEqual(qualifyingDemand(0));
  });
});

describe("the relevance guard for a rival's rows", () => {
  it("a rival-sourced search is supported by that rival's brand, and nothing else is widened", () => {
    const profile = { ...PROFILE, namedRivals: [] };
    expect(passesRelevanceGuard("chameleon alternatives", profile)).toBe(false);
    expect(passesRelevanceGuard("chameleon alternatives", profile, undefined, ["chameleon.io"])).toBe(true);
    // The brand is the whole label, never its parts.
    expect(passesRelevanceGuard("user pilot alternatives", profile, undefined, ["user-pilot.com"])).toBe(false);
    expect(passesRelevanceGuard("pilot training courses", profile, undefined, ["user-pilot.com"])).toBe(false);
  });
});
