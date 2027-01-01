// SPEC §6 (owner D50 of 2026-10-05, issue 1271): rival choice weighs how
// often buyers search a candidate's brand, and a pass buys a brand's volume
// once.
import { describe, expect, it } from "vitest";
import { byDemand, keywordsOwed, mergeDemand, searchesOwed } from "@/lib/market/infer/demand";
import { type BrandDemand, type RivalConclusion } from "@/lib/market/infer/types";

const AT = new Date("2026-10-06T12:00:00Z");

const rival = (domain: string, name: string, basis: RivalConclusion["basis"], searchNames?: string[]): RivalConclusion => ({
  domain,
  name,
  basis,
  reason: "",
  ...(searchNames === undefined ? {} : { searchNames }),
});

/** reachkit.app's candidates, in the order its evidence named them. */
const CANDIDATES = [
  rival("aeoengine.ai", "AEO Engine", "ai_answer"),
  rival("maxaeo.com", "MaxAEO", "ranks"),
  rival("tryprofound.com", "Profound", "same_job", ["profound ai"]),
  rival("peec.ai", "Peec AI", "same_job"),
  rival("otterly.ai", "Otterly", "ai_answer", ["otterly", "otterly ai"]),
];
const DEMAND: BrandDemand = {
  at: "2026-10-05T00:00:00.000Z",
  own: 0,
  brands: { "aeo engine": 70, maxaeo: 0, "profound ai": 6600, "peec ai": 2400, "otterly ai": 720, reachkit: 0 },
};

describe("rivals weighed by brand search volume", () => {
  it("buys only the names it does not hold, and every name again once the read is 30 days old", () => {
    const rivals = [...CANDIDATES, rival("scrunchai.com", "Scrunch AI", "same_job")];
    expect(keywordsOwed({ demand: DEMAND, rivals, own: ["reachkit"], at: AT })).toEqual(["otterly", "scrunch ai"]);
    expect(keywordsOwed({ demand: DEMAND, rivals: CANDIDATES, own: ["reachkit"], at: new Date("2026-11-10T00:00:00Z") })).toHaveLength(7);
  });
});

describe("issue 1314: demand orders rivals that do the same job, and never lets a different product lead", () => {
  // The customer panel's scheduling product: its most-searched "rival" was
  // a free poll tool.
  const SCHEDULING: RivalConclusion[] = [
    rival("calendly.com", "Calendly", "ai_answer"),
    { ...rival("when2meet.com", "When2meet", "ai_answer"), closeness: "partial" },
    rival("acuityscheduling.com", "Acuity Scheduling", "ai_answer"),
    rival("setmore.com", "Setmore", "ai_answer"),
  ];
  const READ: BrandDemand = { at: AT.toISOString(), own: 0, brands: { calendly: 368000, when2meet: 110000, "acuity scheduling": 90500, setmore: 12100 } };

  it("puts a searched rival that does part of the job after every searched rival that does all of it", () => {
    expect(byDemand(SCHEDULING, READ).map((r) => r.name)).toEqual(["Calendly", "Acuity Scheduling", "Setmore", "When2meet"]);
  });
});

describe("D64 (issue 1301): the comparison searches are read with the brands", () => {
  it("keeps what it read apart from the brands, and owes only what it does not hold", () => {
    const merged = mergeDemand({
      demand: DEMAND,
      bought: [],
      searched: ["profound alternatives", "maxaeo alternatives"],
      volumes: [{ keyword: "profound alternatives", searchVolume: 210 }],
      own: ["reachkit"],
      at: AT,
    });
    expect(merged.brands).toEqual(DEMAND.brands);
    expect(merged.searches).toEqual({ "profound alternatives": 210, "maxaeo alternatives": 0 });
    expect(searchesOwed({ demand: merged, wanted: ["profound alternatives", "otterly alternatives"], at: AT })).toEqual(["otterly alternatives"]);
  });
});
