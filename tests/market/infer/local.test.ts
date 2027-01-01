// SPEC §6 (owner D67 of 2026-10-07, issue 1318) — a local business's terms,
// measured searches and rivals are its place's, never the whole country's.
import "../../generate/env";
import { describe, expect, it } from "vitest";
import type { MarketEvidence } from "@/lib/market/infer/evidence";
import { concludeRivals, type RivalsAnswer } from "@/lib/market/infer/infer";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { measuredMarketOf, neverMeasured } from "@/lib/market/questions/measured";
import { matchLocation } from "@/lib/vendors/dataforseo/locations";
import { buildRequest, placeCacheKey } from "@/lib/vendors/dataforseo/transport";

const AUSTIN = { name: "Austin", region: "Texas" };
const IN_AUSTIN = { ...AUSTIN, location: "Austin,Texas,United States" };

const MARKET: MarketConclusion = {
  buyer: "Homeowners in Austin",
  job: "Get a plumbing fault repaired",
  category: "Residential plumbing",
  synonyms: [],
  differentiators: [],
  notOurMarket: ["HVAC installation"],
  categoryReason: "",
  rivals: [],
  terms: [
    { term: "emergency plumber", volume: 74000 },
    { term: "plumber austin", volume: 2900 },
  ],
  searchTerm: "emergency plumber",
  termsAt: "2026-10-07T06:00:00.000Z",
};

describe("terms and measured searches", () => {
  it("a search the country asks is never measured; near me is, only where it can be read from the place", () => {
    const unlocated = measuredMarketOf(MARKET, AUSTIN)!;
    const located = measuredMarketOf(MARKET, IN_AUSTIN)!;
    expect(neverMeasured("water heater repair", unlocated)).toBe("elsewhere");
    expect(neverMeasured("water heater repair austin", unlocated)).toBeNull();
    expect(neverMeasured("plumber near me", unlocated)).toBe("elsewhere");
    expect(neverMeasured("plumber near me", located)).toBeNull();
    expect(neverMeasured("water heater repair", measuredMarketOf(MARKET)!)).toBeNull();
  });
});

describe("rivals come from the place's own results", () => {
  const evidence: MarketEvidence = {
    domain: "northsidepl.com",
    siteName: "Northside Plumbing",
    headline: null,
    measuredUnder: "plumber austin",
    pages: [],
    answers: [],
    ownSearches: [],
    topTens: [{ domain: "mrrfix.com", appearances: 3, title: "Mr. Rooter Plumbing of Austin" }],
  };
  type Candidate = RivalsAnswer["candidates"][number];
  const candidate = (domain: string, name: string, extra: Partial<Candidate>): Candidate => ({ domain, name, kind: "product", inMarket: true, basis: "same_job", reason: "", ...extra });
  const answer: RivalsAnswer = {
    candidates: [
      candidate("rrplumb.com", "Roto-Rooter", { national: true }),
      candidate("mrrfix.com", "Mr. Rooter", { national: true, basis: "ranks" }),
      candidate("radiantpl.com", "Radiant Plumbing", { national: false }),
    ],
  };

  it("a national chain counts only where this place's results show it, and is weighed by its name there", () => {
    const rivals = concludeRivals(answer, evidence, 5, AUSTIN);
    expect(rivals.map((r) => r.name)).toEqual(["Mr. Rooter", "Radiant Plumbing"]);
    expect(rivals[0]).toMatchObject({ national: true, searchNames: ["mr. rooter austin"] });
    expect(rivals[1]!.searchNames).toEqual(["radiant plumbing"]);
  });
});

describe("where the vendor reads", () => {
  const list = [
    { name: "Austin,Texas,United States", kind: "City" },
    { name: "Austin-Bergstrom International Airport,Texas,United States", kind: "Airport" },
    { name: "Portland,Oregon,United States", kind: "City" },
    { name: "Portland,Maine,United States", kind: "City" },
    { name: "Dusseldorf,North Rhine-Westphalia,Germany", kind: "City" },
    { name: "Manchester,England,United Kingdom", kind: "Post town" },
  ];

  it("issue 1441 — two cities of one name are told apart by the other towns the business serves", () => {
    const more = [
      ...list,
      { name: "Austin,Minnesota,United States", kind: "City" },
      { name: "San Antonio,Texas,United States", kind: "City" },
      { name: "Round Rock,Texas,United States", kind: "City" },
      { name: "South Portland,Maine,United States", kind: "City" },
    ];
    expect(matchLocation(more, { name: "Austin" })).toBeNull();
    expect(matchLocation(more, { name: "Austin" }, [{ name: "San Antonio" }, { name: "Round Rock" }])).toBe("Austin,Texas,United States");
    expect(matchLocation(more, { name: "Austin" }, [{ name: "Nowhere" }])).toBeNull();
  });

  it("Google's results are read from the city; volumes, which the vendor holds by country, from the country", () => {
    const locale = { country: "US", language: "en", place: IN_AUSTIN } as const;
    const where = (path: string): unknown => JSON.parse(buildRequest({ path, mode: "live", locale, fields: { keyword: "plumber austin" } }).body)[0].location_name;
    expect(where("/v3/serp/google/organic/live/advanced")).toBe("Austin,Texas,United States");
    expect(where("/v3/serp/google/ai_mode/live/advanced")).toBe("Austin,Texas,United States");
    expect(where("/v3/dataforseo_labs/google/keyword_overview/live")).toBe("United States");
    expect(placeCacheKey(locale)).not.toBe(placeCacheKey({ country: "US", language: "en" }));
  });
});
