// BUILD §7 — the two bars, and the property that keeps Reach reachable.
import "../env";
import { describe, expect, it } from "vitest";
import { WINNABILITY } from "../../../src/lib/config/constants";
import { suggestionsWindow } from "@/lib/market/questions/market-set";
import { difficultyBand } from "@/lib/opportunities/winnability/band";
import { footprintRows, provenForPass, provenOf, type Proven } from "@/lib/market/footprint";
import type { Profile } from "@/lib/market/questions/profile";
import { measured, unmeasured } from "@/lib/measure/measured";
import type { StoredReport } from "@/lib/scan/report";
import {
  difficultyCeiling,
  winnableDifficulty,
  qualifyingBar,
  qualifyingDemand,
  winnableBar,
  winnableDemand,
} from "../../../src/lib/opportunities/winnability/bars";

describe('§7, quoted: "a Write target qualifies only if its top-10 contains at least one domain whose ranked count <= max(500, 5x customer\'s)"', () => {
  it("the qualifying bar is the greater of the floor and the multiple", () => {
    expect(qualifyingBar(0)).toBe(500);
    expect(qualifyingBar(50)).toBe(500); // 5 x 50 = 250, below the floor
    expect(qualifyingBar(100)).toBe(500); // exactly at the floor
    expect(qualifyingBar(200)).toBe(1000); // 5 x 200, above the floor
  });

  it("the bars read the pins and are not a second copy of the four numbers", () => {
    const own = 137;
    expect(qualifyingBar(own)).toBe(
      Math.max(WINNABILITY.qualifyFloor, WINNABILITY.qualifyMultiple * own)
    );
    expect(winnableBar(own)).toBe(
      Math.max(WINNABILITY.nearFloor, WINNABILITY.nearMultiple * own)
    );
  });
});

describe("the winnable bar sits strictly inside the qualifying bar, for every customer", () => {
  it("winnableBar(r) < qualifyingBar(r) over the whole non-negative range", () => {
    // The property, not three examples: it is the only reason the Reach
    // band is reachable at all, and it is what would catch someone raising
    // `WINNABILITY.nearFloor` to the qualifying floor.
    for (const ownRanked of [0, 1, 9, 49, 50, 51, 99, 100, 249, 250, 251, 1000, 10_000, 1e6]) {
      expect(winnableBar(ownRanked)).toBeLessThan(qualifyingBar(ownRanked));
    }
  });
});

describe('§6.6, quoted: "winnability `max(500, 5xranked)` keeps winnable targets non-empty at ranked = 0"', () => {
  it("a customer who ranks for nothing still has both bars positive", () => {
    expect(winnableBar(0)).toBeGreaterThan(0);
    expect(qualifyingBar(0)).toBeGreaterThan(0);
  });
});

describe("the bar takes one number and nothing else", () => {
  it("neither function has a second parameter a per-customer threshold could arrive through", () => {
    // §17 bars settings that tune the engine. This is that, as a shape:
    // there is no options object, no site id, and no configuration — so
    // two customers cannot be held to two thresholds.
    expect(qualifyingBar.length).toBe(1);
    expect(winnableBar.length).toBe(1);
  });
});

describe("the demand ceilings scale with the site's proven search (SPEC §0 Footprint)", () => {
  it("read the pins, and the winnable ceiling sits strictly inside the qualifying one", () => {
    for (const proven of [0, 3, 99, 100, 320, 30_000]) {
      expect(qualifyingDemand(proven)).toBe(Math.max(WINNABILITY.demandFloor, WINNABILITY.provenMultiple * proven));
      expect(winnableDemand(proven)).toBe(Math.max(WINNABILITY.demandNearFloor, proven));
      expect(winnableDemand(proven)).toBeLessThan(qualifyingDemand(proven));
    }
  });
});

describe("the difficulty ceilings scale with the site's own footprint (SPEC §6, owner walk 2026-09-17, issue 858)", () => {
  it("cold start is the strictest, the ceiling rises with own ranked, and the winnable one sits strictly inside it until both reach 100", () => {
    expect(difficultyCeiling(0)).toBe(WINNABILITY.difficultyFloor);
    expect(winnableDifficulty(0)).toBe(WINNABILITY.difficultyNearFloor);
    let previous = -1;
    for (const ownRanked of [0, 3, 30, 848, 30_000, 10 ** 9]) {
      const ceiling = difficultyCeiling(ownRanked);
      expect(ceiling).toBeGreaterThanOrEqual(previous);
      expect(ceiling).toBeLessThanOrEqual(100);
      expect(winnableDifficulty(ownRanked)).toBeLessThanOrEqual(ceiling);
      if (ceiling < 100) expect(winnableDifficulty(ownRanked)).toBeLessThan(ceiling);
      previous = ceiling;
    }
    expect(difficultyCeiling(30_000)).toBeGreaterThan(difficultyCeiling(3));
  });

  it("the searches a site has proven raise the ceiling the vendor's count alone would set", () => {
    expect(difficultyBand({ difficulty: 37, ownRanked: 0, proven: { volume: 0, count: 5 } })).toBe("reach");
    expect(difficultyBand({ difficulty: 37, ownRanked: 0, proven: { volume: 0, count: 0 } })).toBe("not-yet");
    expect(suggestionsWindow(0, { volume: 0, count: 5 }).maxDifficulty).toBe(38);
  });
});

// What a site has proven (SPEC §0 Footprint): read from stored rows only, never from its own name or another market, and never falling.
const PROOF_AT = new Date("2026-12-12T00:00:00Z");
const DOMAIN = "acmeplumbing.com";
const PROFILE: Profile = { category: "plumbing", job: "fix leaks and blocked drains", offeringType: "plumbing", audienceTerms: ["homeowners"], namedRivals: [], vocabulary: ["plumber", "plumbing", "drain"], brandTokens: ["acmeplumbing"] };
const hit = (domain: string, position: number) => ({ domain, url: `https://${domain}/`, position, title: "" });

/** A plumber with no Search Console: an organic place and a local pack place in its twelve, its own name and another market in its ranked rows. */
function plumber(): StoredReport {
  const searches = [{ keyword: "blocked drain plumber", volume: 1300 }, { keyword: "plumber near me", volume: 2400 }];
  return {
    domain: DOMAIN,
    market: measured({ profile: PROFILE, suggestions: [], totalVolume: 0 }, PROOF_AT),
    questions: measured(searches.map((search) => ({ search })), PROOF_AT),
    serps: [measured({ organic: [hit("rival.example", 1), hit(DOMAIN, 4)], localPack: [] }, PROOF_AT), measured({ organic: [hit("rival.example", 1)], localPack: [hit(DOMAIN, 1)] }, PROOF_AT)],
    ownRankedRows: [
      { keyword: "acmeplumbing reviews", position: 1, searchVolume: 5000, url: `https://${DOMAIN}/` },
      { keyword: "cheap flights to austin", position: 2, searchVolume: 90_000, url: `https://${DOMAIN}/blog` },
    ],
    pageQuestions: null,
  } as unknown as StoredReport;
}

const NEW_SITE = { ...plumber(), questions: unmeasured("not_attempted", PROOF_AT), serps: [], ownRankedRows: [] } as StoredReport;
const rows = (report: StoredReport) => footprintRows({ report, market: null, readings: [] });

describe("the proof", () => {
  it("a site with no Search Console gets its figure from its stored results pages, a local pack place included", () => {
    const proven = provenOf(rows(plumber()), null);
    expect(proven).toEqual({ volume: 2400, count: 2, search: "plumber near me", place: 1, from: "local_pack" });
    expect(qualifyingDemand(proven.volume)).toBe(9600);
  });

  it("a new site stays at 300", () => {
    const proven = provenOf(rows(NEW_SITE), null);
    expect(proven).toMatchObject({ volume: 0, count: 0 });
    expect(qualifyingDemand(proven.volume)).toBe(300);
  });

  it("its own name and another market's searches are excluded, however big", () => {
    const ranked = rows(plumber()).filter((row) => row.from === "ranked");
    expect(ranked.map((row) => ({ search: row.search, branded: row.branded, onMarket: row.onMarket }))).toEqual([
      { search: "acmeplumbing reviews", branded: true, onMarket: false },
      { search: "cheap flights to austin", branded: false, onMarket: false },
    ]);
    expect(provenOf(ranked, null)).toMatchObject({ volume: 0, count: 0 });
  });

  it("never falls below the stored proof", () => {
    const stored: Proven = { volume: 5400, count: 9, search: "water heater repair", place: 12, from: "console" };
    expect(provenOf(rows(plumber()), stored)).toEqual(stored);
    expect(provenOf(rows(NEW_SITE), stored)).toEqual(stored);
  });

  it("a pass that cannot read the stored proof stores none, so the stored one stands", async () => {
    const store = { refreshPages: async () => [], storedProven: async (): Promise<Proven | null> => Promise.reject(new Error("read failed")) };
    expect(await provenForPass(store, { siteId: "site", report: NEW_SITE, market: null })).toBeUndefined();
    const stored: Proven = { volume: 5400, count: 9 };
    expect(await provenForPass({ ...store, storedProven: async () => stored }, { siteId: "site", report: NEW_SITE, market: null })).toEqual(stored);
  });
});
