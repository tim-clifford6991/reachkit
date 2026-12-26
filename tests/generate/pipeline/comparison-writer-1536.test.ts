// Issue 1536: the writer is told which products the pack holds no price for
// (a FAQ said "Peec AI's own pricing page does not state a plan price").
import "../env";
import { describe, expect, it, vi } from "vitest";
import { TEMPLATES } from "../../../src/lib/generate/templates";
import { AT, fakeCost, opportunity, pack, pageParts } from "../fixtures";

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));
const { writePage } = await import("../../../src/lib/generate/pipeline/write");
const { batteryBasis } = await import("../../../src/lib/generate/pipeline/battery");

const claim = (product: string, kind: "rival_pricing" | "rival_features") => ({ url: `https://${product}/p`, title: product, readAt: AT.toISOString(), passage: "From £85.", kind, product });

describe("issue 1536: comparisons the writer can get right", () => {
  it("names the unpriced products to the writer, with the rule to say nothing of their price", async () => {
    llmMock.mockResolvedValue({ kind: "measured", value: pageParts(), at: AT });
    const rivals = [{ name: "Fleetfoot", domain: "fleetfoot.example" }, { name: "Trailmax", domain: "trailmax.example" }];
    const claims = [claim("fleetfoot.example", "rival_pricing"), claim("trailmax.example", "rival_features")];
    const written = pack({ type: "listicle", business: { ...pack().business, market: { rivals } }, claims, products: claims.map((one) => ({ domain: one.product, pages: [one.url] })) });
    await writePage(fakeCost(), { template: TEMPLATES.listicle, pack: written, pageType: "product", length: { floor: 900, ceiling: 1400 } });
    const input = llmMock.mock.calls[0]?.[1].input as { unpriced?: string[]; rules: string[] };
    expect([input.unpriced, input.rules.filter((rule) => rule.startsWith("`unpriced`")).length]).toEqual([["Trailmax"], 1]);
  });

  it("a page setting two rivals against each other is stored as a product page and written as a comparison that offers the business", async () => {
    const rivals = [{ name: "Fleetfoot", domain: "fleetfoot.example" }, { name: "Trailmax", domain: "trailmax.example" }];
    const typeOf = (search: string) => {
      const written = pack({ type: "listicle", target: { ...pack().target, searches: [search] }, business: { ...pack().business, market: { rivals } } });
      return batteryBasis({ pack: written, opportunity: opportunity({ type: "comparison_page", targetQuery: search, pageType: "product" }), site: { businessName: null, domain: "a.example", doNotClaim: [], rivals: [] }, facts: [] }).pageType;
    };
    expect(["Fleetfoot vs Trailmax", "Fleetfoot im Vergleich zu Trailmax", "Fleetfoot alternatives"].map(typeOf)).toEqual(["market_comparison", "market_comparison", "product"]);
  });
});
