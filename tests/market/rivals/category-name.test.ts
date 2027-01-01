// SPEC §6 (2026-10-09, issue 1369): a rival whose name is the category's own
// words has no brand to read. Driven on the market the customer panel's
// pass of tattly.com stored on 2026-10-09, so nothing is bought.
import { describe, expect, it } from "vitest";
import { byDemand } from "@/lib/market/infer/demand";
import type { BrandDemand, MarketConclusion } from "@/lib/market/infer/types";
import { measuredMarketOf, neverMeasured } from "@/lib/market/questions/measured";
import { withoutCategoryNames } from "@/lib/market/rivals/category-name";
import { rivalBrandOnly } from "@/lib/opportunities/derive/topics";
import stored from "../fixtures/tattly-panel-2026-10-09.json";

describe("tattly.com's stored market, read again", () => {
  const before = stored.market as unknown as MarketConclusion;
  const rivals = withoutCategoryNames(before.rivals, before, "en");
  // What a pass reads now: no rival is called by the category's words, so no volume is read under them.
  const demand: BrandDemand = { ...before.demand!, brands: Object.fromEntries(Object.entries(before.demand!.brands).filter(([name]) => name !== "temporary tattoos")) };
  const after: MarketConclusion = { ...before, rivals: byDemand(rivals, demand), demand };

  it("keeps that rival, called by its domain, and leaves every other as it was", () => {
    const rival = rivals.find((r) => r.domain === "temporarytattoos.com");
    expect(rival).toMatchObject({ name: "temporarytattoos.com", searchNames: ["temporarytattoos.com"] });
    expect(rivals.filter((r) => r.domain !== "temporarytattoos.com")).toEqual(before.rivals.slice(1));
  });

  it("no measured search is left out as a rival's name", () => {
    const was = measuredMarketOf(before);
    const now = measuredMarketOf(after);
    expect(was && neverMeasured("temporary tattoos", was)).toBe("brand");
    for (const search of stored.searches) expect(now && neverMeasured(search, now)).not.toBe("brand");
    expect(rivalBrandOnly("temporary tattoos", { market: after, own: ["tattly"], rivals: [] })).toBe(false);
  });
});
