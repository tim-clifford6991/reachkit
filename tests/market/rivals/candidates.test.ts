import { describe, expect, it } from "vitest";
import { onMarketCandidates, serpRivalCandidates } from "../../../src/lib/market/rivals/candidates.ts";
import { SERP_RIVAL_SIZING } from "../../../src/lib/config/constants.ts";
import type { MarketSerp } from "../../../src/lib/market/views.ts";

function serp(domains: readonly string[]): MarketSerp {
  return {
    organic: domains.map((domain, i) => ({ position: i + 1, domain })),
    aiOverview: { present: false, referenceDomains: [] },
  };
}

const MANY = SERP_RIVAL_SIZING.candidatesMax;

describe("every question's own top ten gets a candidate before any gets a second", () => {
  it("a market whose head domains repeat does not spend the whole allowance on them", () => {
    // Four searches. Three share the same two large domains; the fourth —
    // the long-tail one a cold-start site is actually offered — holds a
    // domain of its own. With three candidates to spend, the small one is
    // still among them.
    const picked = serpRivalCandidates({
      serps: [
        serp(["giant.com", "big.com"]),
        serp(["giant.com", "big.com"]),
        serp(["giant.com", "big.com"]),
        serp(["giant.com", "reachable.com"]),
      ],
      ownDomain: "customer.com",
      max: 3,
    });
    expect(picked).toContain("reachable.com");
  });

  it("never more than the max, and never a domain twice", () => {
    const serps = Array.from({ length: 12 }, (_, i) =>
      serp([`giant.com`, `mid-${i}.com`, `small-${i}.com`])
    );
    const picked = serpRivalCandidates({ serps, ownDomain: "customer.com", max: MANY });
    expect(picked).toHaveLength(MANY);
    expect(new Set(picked).size).toBe(picked.length);
  });
});

describe("D64 (issue 1301): only an on-market candidate is sized", () => {
  const market = {
    rivals: [{ domain: "otterly.ai", name: "Otterly", basis: "ai_answer" as const, reason: "" }],
    demand: { at: "2026-10-06T00:00:00.000Z", own: 0, brands: { "peec ai": 2400, "llm pulse": 0, temso: 30, "otterly ai": 720 } },
  };
  const candidates = ["hubspot.com", "builtin.com", "otterly.ai", "peec.ai", "llmpulse.ai", "temso.ai"];

  it("keeps a rival in force and a product whose brand buyers search, and never a publisher", () => {
    expect(onMarketCandidates({ candidates, market, answers: [] })).toEqual(["otterly.ai", "peec.ai"]);
  });
});
