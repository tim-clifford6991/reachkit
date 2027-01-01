// Who holds a search the customer is absent from, counted over the searches that were measured.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPresenceCard } from "../../../src/lib/market/rivals/presence.ts";
import type { RivalCandidate } from "../../../src/lib/market/rivals/derive.ts";
import { measured, type Measured } from "../../../src/lib/measure/measured.ts";
import type { MarketSerp, SelectedSearchView } from "../../../src/lib/market/views.ts";
const AT = new Date("2026-09-05T10:00:00.000Z");

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

function serp(domains: string[]): MarketSerp {
  return {
    organic: domains.map((domain, i) => ({ position: i + 1, domain })),
    aiOverview: { present: false, referenceDomains: [] },
  };
}

const ok = (domains: string[]): Measured<MarketSerp> => measured(serp(domains), AT);

function search(keyword: string, volume: number): SelectedSearchView {
  return { keyword, volume };
}

function candidate(domain: string): RivalCandidate {
  return { domain, top10Appearances: 0, aiCitations: 0, score: 0 };
}

describe("D67, owner ruling 2026-10-15 (issue 1441) — the local pack counts as the top ten", () => {
  it("the site in a search's local pack holds that search, and so does a rival there", () => {
    const local: MarketSerp = { ...serp(["directory.com"]), localPack: [{ domain: "www.customer.com" }, { domain: "rival-a.com" }] };
    const card = buildPresenceCard({
      serps: [measured(local, AT), ok(["directory.com"])],
      selected: [search("plumber leeds", 900), search("emergency plumber leeds", 300)],
      ownDomain: "customer.com",
      rivals: [candidate("rival-a.com")],
    });
    expect(card.you.top10Count).toBe(1);
    expect(card.rivals).toEqual([{ domain: "rival-a.com", top10Count: 1 }]);
    expect(card.absentFrom.map((a) => a.keyword)).toEqual(["emergency plumber leeds"]);
  });
});

describe("who is first is a business, never a source", () => {
  const first = (row: { domain: string; url?: string; title?: string }, more: Partial<Parameters<typeof buildPresenceCard>[0]> = {}) =>
    buildPresenceCard({
      serps: [measured({ organic: [{ position: 1, ...row }], aiOverview: { present: false, referenceDomains: [] } }, AT)],
      selected: [search("q", 900)],
      ownDomain: "customer.com",
      rivals: [],
      ...more,
    }).absentFrom.find((row) => row.topHolderSource !== true)?.topHolder ?? null;

  it("names no public body, job page, article or stored source at position 1", () => {
    expect(first({ domain: "www.yourcareer.gov.au", title: "Bakers" })).toBeNull();
    expect(first({ domain: "bakingcareer.com.au", title: "Baking Career - Everything you need to know" })).toBeNull();
    expect(first({ domain: "eater.co.uk", title: "10 best bakeries in Leeds" })).toBeNull();
    expect(first({ domain: "guide.co.uk", title: "Bakeries" }, { sources: ["guide.co.uk"] })).toBeNull();
    expect(first({ domain: "www.brumbys.com.au", title: "Fresh bread" })).toBe("brumbys.com.au");
  });
});

describe("a search whose top ten hides its holders behind Google redirects", () => {
  const stored = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures/au-baker-d149c119.json"), "utf8")) as { organic: MarketSerp["organic"] };
  const bakerSerp: MarketSerp = { organic: stored.organic, aiOverview: { present: false, referenceDomains: [] } };
  const baker = measured(bakerSerp, AT);

  it("stored AU baker top ten (d149c119): baker is not among the searches the customer does not show up on", () => {
    const card = buildPresenceCard({
      serps: [baker, ok(["rival-a.com"])],
      selected: [search("baker", 9900), search("bread", 100)],
      ownDomain: "bakersdelight.com.au",
      rivals: [candidate("rival-a.com")],
    });
    expect(card.absentFrom.map((row) => row.keyword)).toEqual(["bread"]);
    expect(card.measuredSearches).toBe(1);
    expect(card.you.top10Count).toBe(0);
  });
});
