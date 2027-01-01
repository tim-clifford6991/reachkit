import { beforeEach, describe, expect, it, vi } from "vitest";
import { deriveRivals } from "../../../src/lib/market/rivals/derive.ts";
import type { MarketSerp } from "../../../src/lib/market/views.ts";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

function serp(a: { organic?: string[]; cited?: string[] }): MarketSerp {
  return {
    organic: (a.organic ?? []).map((domain, i) => ({ position: i + 1, domain })),
    aiOverview: { present: (a.cited ?? []).length > 0, referenceDomains: a.cited ?? [] },
  };
}

describe('BUILD §6.6 — "strip the customer\'s own domain … partition against the sources"', () => {
  it("a store page is a listing: the app it lists is not a rival under the store's domain (issue 1417)", () => {
    const { rivals } = deriveRivals({
      serps: [serp({ organic: ["play.google.com", "apps.apple.com", "rival.com"] }), serp({ organic: ["rival.com"] })],
      ownDomain: "customer.com",
    });
    expect(rivals.map((r) => r.domain)).toEqual(["rival.com"]);
  });

  it("a domain the AI overview cites only for articles is their publisher, not a rival; a top-ten place counts whatever the page (issue 1417)", () => {
    const one: MarketSerp = {
      organic: [{ position: 1, domain: "hubspot.com" }],
      aiOverview: {
        present: true,
        referenceDomains: ["zapier.com", "otterly.ai"],
        referenceUrls: ["https://zapier.com/blog/best-ai-visibility-tool/", "https://otterly.ai/pricing"],
      },
    };
    const { rivals } = deriveRivals({ serps: [one, one], ownDomain: "customer.com" });
    expect(rivals.map((r) => r.domain)).toEqual(["otterly.ai", "hubspot.com"]);
  });
});

describe("issue 1357 — an AI Overview whose sources were not loaded", () => {
  it("changes no rival's count: the SERP derives as it does without the overview", () => {
    const organic = [{ position: 1, domain: "rival.com" }];
    const unread = deriveRivals({
      serps: [{ organic, aiOverview: { present: true, referenceDomains: [], unread: true } }],
      ownDomain: "example.com",
    });
    const none = deriveRivals({ serps: [{ organic, aiOverview: { present: false, referenceDomains: [] } }], ownDomain: "example.com" });
    expect(unread).toEqual(none);
  });
});

describe("D67, owner ruling 2026-10-15 (issue 1441) — the local pack counts as the top ten", () => {
  it("a business in a search's local pack is a rival found on that search, once however it also ranks", () => {
    const local: MarketSerp = { ...serp({ organic: ["directory-rival.com", "pack-and-organic.com"] }), localPack: [{ domain: "pack-only.co.uk" }, { domain: "pack-and-organic.com" }, { domain: "customer.com" }] };
    const { rivals } = deriveRivals({ serps: [local, serp({ organic: ["pack-only.co.uk"] })], ownDomain: "customer.com", local: true });
    expect(rivals.find((r) => r.domain === "pack-only.co.uk")?.top10Appearances).toBe(2);
    expect(rivals.find((r) => r.domain === "pack-and-organic.com")?.top10Appearances).toBe(1);
    expect(rivals.some((r) => r.domain === "customer.com")).toBe(false);
  });
});

describe("issue 1449 — a rival is a business found across the market, never one search's chance", () => {
  const packed = (organic: string[], pack: string[]): MarketSerp => ({ ...serp({ organic }), localPack: pack.map((domain) => ({ domain })) });

  it("for a local business the map's businesses lead, the most often shown first", () => {
    const serps = [packed(["big.com"], ["corner.co.uk", "street.co.uk"]), packed(["big.com"], ["street.co.uk"]), serp({ organic: ["big.com"] })];
    expect(deriveRivals({ serps, ownDomain: "customer.com", local: true }).rivals.map((r) => r.domain)).toEqual(["street.co.uk", "corner.co.uk", "big.com"]);
    // Issue 1468: a map on its searches does not make a market local; in a
    // national one the map's businesses are another town's.
    expect(deriveRivals({ serps, ownDomain: "customer.com" }).rivals.map((r) => r.domain)).toEqual(["big.com"]);
  });
});

describe("a public body and a job seeker's search give no rival, except to a business that recruits or trains", () => {
  type Row = [domain: string, title: string];
  const titled = (rows: Row[]): MarketSerp => ({
    organic: rows.map(([domain, title], i) => ({ position: i + 1, domain, url: `https://${domain}/`, title })),
    aiOverview: { present: false, referenceDomains: [] },
  });
  // An Australian occupation search: careers pages, job boards and a recruiter.
  const baker = titled([
    ["www.yourcareer.gov.au", "Baker | Your Career"],
    ["bakingcareer.com.au", "Baking Career - Everything you need to know"],
    ["www.seek.com.au", "Baker Jobs in Australia - SEEK"],
    ["au.jora.com", "Baker Jobs in Australia (with Salaries) - Jora"],
    ["www.hays.com.au", "Baker job description"],
    ["www.brumbys.com.au", "Brumby's Bakeries | Fresh bread"],
  ]);
  const bread = titled([
    ["www.woolworths.com.au", "Bread | Woolworths"],
    ["www.coles.com.au", "Bread | Coles"],
    ["www.phillippas.com.au", "Phillippa's Bakery"],
    ["bakingcareer.com.au", "Baking Career - Everything you need to know"],
    ["www.seek.com.au", "Bakery Jobs in Sydney - SEEK"],
  ]);
  const warehouse = titled([
    ["www.seek.com.au", "Warehouse Jobs in Sydney NSW - SEEK"],
    ["www.adecco.com.au", "Warehouse jobs Sydney | Adecco"],
    ["www.randstad.com.au", "Warehouse Jobs in Sydney"],
  ]);
  const domains = (a: Parameters<typeof deriveRivals>[0]) => deriveRivals(a).rivals.map((rival) => rival.domain);

  it("a bakery's mostly-jobs search gives no rival, and its bread search with one job row is kept", () => {
    const rivals = domains({ serps: [baker, bread], ownDomain: "bakersdelight.com.au", category: "bakery" });
    expect(rivals).toEqual(["woolworths.com.au", "coles.com.au", "phillippas.com.au", "seek.com.au"]);
  });

  it("a recruitment agency keeps the same searches' rivals", () => {
    const rivals = domains({ serps: [baker, warehouse], ownDomain: "agency.com.au", category: "recruitment agency" });
    expect(rivals).toEqual(expect.arrayContaining(["bakingcareer.com.au", "seek.com.au", "adecco.com.au"]));
    expect(rivals).not.toContain("yourcareer.gov.au");
  });
});

describe("a site whose every top-ten page is a job, career or explainer page is a publisher, whatever the overviews cite", () => {
  type Row = [domain: string, url: string, title: string];
  const searched = (rows: Row[], cited: string[]): MarketSerp => ({
    organic: rows.map(([domain, url, title], i) => ({ position: i + 1, domain, url, title })),
    aiOverview: { present: true, referenceDomains: cited.map((url) => new URL(url).hostname), referenceUrls: cited },
  });
  const guide: Row = ["bakingcareer.com.au", "https://bakingcareer.com.au/what-does-a-baker-do/", "What does a baker do? | Baking Career"];
  const shops: Row[] = [
    ["www.phillippas.com.au", "https://www.phillippas.com.au/", "Phillippa's Bakery"],
    ["www.lunebakery.com", "https://www.lunebakery.com/", "Lune Croissanterie"],
  ];

  it("a career guide with one organic row and one AI citation is no rival", () => {
    const { rivals, sources } = deriveRivals({ serps: [searched([guide, ...shops], [guide[1]])], ownDomain: "bakersdelight.com.au", category: "bakery" });
    expect(rivals.map((rival) => rival.domain)).toEqual(["phillippas.com.au", "lunebakery.com"]);
    expect(sources).toContain("bakingcareer.com.au");
  });

  it.each(["Smith Electrical | No Job Too Small", "Smith Electrical | Small jobs and rewiring"])("a local electrician's home page titled %j stays a rival", (title) => {
    const home: Row = ["www.smithelectrical.co.uk", "https://www.smithelectrical.co.uk/", title];
    const sparks: Row[] = [["www.leedssparks.co.uk", "https://www.leedssparks.co.uk/", "Leeds Sparks"], ["www.voltleeds.co.uk", "https://www.voltleeds.co.uk/", "Volt Leeds"]];
    const both = [searched([home, ...sparks], []), searched([home, ...sparks], [])];
    expect(deriveRivals({ serps: both, ownDomain: "customer.co.uk", local: true, category: "electrician" }).rivals.map((rival) => rival.domain)).toContain("smithelectrical.co.uk");
  });
});
