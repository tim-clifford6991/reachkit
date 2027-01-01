// SPEC §6 (owner D65 of 2026-10-07, issue 1303): which searches a pass
// measures. The owner's rule is that no word list or threshold is tuned to
// one market, so each case below is a different kind of business.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { measuredMarketOf, neverMeasured } from "@/lib/market/questions/measured";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

function market(over: Partial<MarketConclusion>): MarketConclusion {
  return { buyer: "", job: "", category: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [], ...over };
}

const DENTIST = market({
  category: "Family dental care in Leeds",
  synonyms: ["gentle dentistry"],
  notOurMarket: ["Dental laboratory services", "Orthodontic software"],
  termsAt: "2026-10-07T00:00:00.000Z",
  searchTerm: "dentist leeds",
  terms: [
    { term: "emergency dentist leeds", volume: 1900 },
    { term: "dentist leeds", volume: 5400 },
    { term: "crown", volume: 40500, polluted: true },
    { term: "gentle family dentistry", volume: 0 },
  ],
  rivals: [{ domain: "brightsmile.co.uk", name: "Bright Smile", basis: "ranks", reason: "", searchNames: ["bright smile leeds"] }],
  demand: { at: "2026-10-07T00:00:00.000Z", own: 0, brands: { "bright smile leeds": 320, "city dental": 210 } },
});

describe("what is never measured", () => {
  const m = measuredMarketOf(DENTIST)!;

  it("a search that uses a term from notOurMarket, whole or without its closing word", () => {
    expect(neverMeasured("best orthodontic software", m)).toBe("not_our_market");
    expect(neverMeasured("dental laboratory near me", m)).toBe("not_our_market");
    expect(neverMeasured("dental implants leeds", m)).toBeNull();
  });

  it("a search that is only a rival's name or another product's, but not the name beside another word", () => {
    expect(neverMeasured("Bright Smile", m)).toBe("brand");
    expect(neverMeasured("brightsmile.co.uk", m)).toBe("brand");
    expect(neverMeasured("city dental", m)).toBe("brand");
    expect(neverMeasured("bright smile reviews", m)).toBeNull();
  });
  it("a search for another place of the same name, and never the place's own", () => {
    const at = (name: string, region: string) => ({ ...m, place: { name, region, location: `${name},X,Y` } });
    expect(neverMeasured("dentist portland tn", at("Portland", "OR"))).toBe("elsewhere");
    expect(neverMeasured("dentist portland near me", at("Portland", "OR"))).toBeNull();
    expect(neverMeasured("electrician leeds near me", at("Leeds", "UK"))).toBeNull();
    expect(neverMeasured("kaffee düsseldorf to go", at("Düsseldorf", "NW"))).toBeNull();
  });
});
