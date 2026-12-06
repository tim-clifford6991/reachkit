// SPEC §7 *Two pools of facts*: in production a list of alternatives cited 24 of 24 claims off the rivals' own pages, 0 independent.
import { describe, expect, it } from "vitest";
import type { MarketFact } from "../../../src/lib/generate/pipeline/research";
import { bySite, byTier, citedIndependent, marketNewsRows, mixOf, tiered, withRoom } from "../../../src/lib/generate/pipeline/source-tier";

const rivals = ["otterly.ai", "peec.ai", "tryprofound.com", "tryanalyze.ai"];
const fact = (url: string, at: number, product?: string) => ({ url, passage: `claim ${at}`, kind: product === undefined ? "study" : "rival_pricing", ...(product === undefined ? {} : { product }) }) as unknown as MarketFact;
const own = rivals.flatMap((domain) => Array.from({ length: 8 }, (_, at) => fact(`https://${domain}/pricing`, at, domain)));
const judged = (source: NonNullable<MarketFact["judged"]>["source"], more: MarketFact["judged"] = {}) => ({ judged: { source, onSubject: true, ownFinding: true, ...more } });
const review = "https://reviews.example/compare/otterly-vs-peec", wire = "https://markets.chroniclejournal.com/article/getnews-2026-2-17-top-agencies";
const pages = [{ url: review, text: "Otterly AI and Peec AI compared by users" }, { url: wire, text: "Top agencies ranked" }];

describe("a list of alternatives keeps room for independent sources", () => {
  it("tiers a review site above the rivals, a wire last, and keeps room in the 24", () => {
    const facts = tiered([...own, { ...fact(review, 0), ...judged("list") }, fact(wire, 0)], { rivals, products: rivals, language: "en", pages, capped: new Set() });
    expect(facts.slice(-2).map((each) => each.tier)).toEqual(["review", "wire"]);
    const dealt = withRoom(byTier(facts), 24, 6);
    expect(dealt.filter((each) => each.tier === "vendor")).toHaveLength(23);
    expect(dealt[0]?.url).toBe(review);
  });
});

describe("a page's tier and the strong count follow the claims call's label, after the address checks", () => {
  it("maps each label, counts strong on-subject sites only, ranks an off-subject page last, and keeps an unlabelled claim's stored tier", () => {
    const labelled = [["https://council.example/rules", judged("official")], ["https://paper.example/a", judged("publication")], ["https://survey.example/s", judged("study")], ["https://blog.example/b", judged("study", { ownFinding: false })], ["https://shop.example/c", judged("seller")], ["https://dir.example/d", judged("list")], ["https://news.example/e", judged("publication", { onSubject: false })], ["https://uni.ac.uk/f", {}], ["https://old.example/g", { tier: "publication" }]] as const;
    const facts = tiered(labelled.map(([url, more], at) => ({ ...fact(url, at), ...more, publishedAt: "2026-10-19" }) as MarketFact), { rivals: [], products: rivals, language: "en", pages: [], capped: new Set() });
    expect(facts.map((each) => [each.tier, each.secondHand, each.publishedAt, each.offSubject])).toEqual([["primary", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", undefined], ["original", undefined, "2026-10-19", undefined], ["other", true, undefined, undefined], ["vendor", undefined, "2026-10-19", undefined], ["review", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", true], ["primary", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", undefined]]);
    expect([mixOf(facts, { siteId: "s", cappedSkipped: 0, minimum: 0 }).independent, citedIndependent(facts, (url) => !url.includes("old."))]).toEqual([5, 4]);
    expect(byTier(facts).at(-1)?.url).toBe("https://news.example/e");
  });
  it("never tiers a followed page original where it attributes the figure to someone else, in any trade or language (production, 5 Dec: a vendor's blog quoting Reuters)", () => {
    const via = (url: string, passage: string) => ({ ...fact(url, 0), passage, via: "https://repeater.example/a", publishedAt: "2025-03-01" }) as MarketFact;
    const read = (language: "en" | "de", ...pairs: [string, string][]) => tiered(pairs.map(([url, passage]) => via(url, passage)), { rivals: [], products: [], language, pages: [], capped: new Set() }).map((each) => [each.tier, each.secondHand, each.publishedAt]);
    expect(read("en", ["https://www.semrush.com/blog/chatgpt", "ChatGPT had over 400 million weekly active users as of February 2025, according to Reuters."], ["https://example.com/study", "Our panel of 1,200 users grew 40% in 2025."])).toEqual([["other", true, undefined], ["original", undefined, "2025-03-01"]]);
    expect(read("en", ["https://www.checkatrade.com/blog/cost-guides/boiler-cost", "A new boiler costs £2,500 on average in 2025, according to the Heating and Hotwater Industry Council."], ["https://www.hhic.org.uk/sales-2025", "Members installed 1,600,000 gas boilers across the UK in 2025."])).toEqual([["other", true, undefined], ["original", undefined, "2025-03-01"]]);
    expect(read("de", ["https://www.backportal.example/brotpreise", "Laut Statistischem Bundesamt stieg der Brotpreis 2025 um 4,5%."], ["https://www.destatis.de/DE/Presse/brot", "Der Brotpreis stieg 2025 gegenüber dem Vorjahr um 4,5%."])).toEqual([["other", true, undefined], ["original", undefined, "2025-03-01"]]);
  });
});

describe("a study slot is filled from the news the weekly pass already bought", () => {
  it("reads the stored stories inside the news window, newest first (production, 5 Dec: 0 publication)", () => {
    const claim = (url: string, publishedAt: string) => ({ url, publisher: new URL(url).hostname, publishedAt, quote: "q" });
    const rows = marketNewsRows([{ changes: [{ claims: [claim("https://paper.example/old", "2024-11-01"), claim("https://paper.example/a", "2026-11-20"), claim("https://paper.example/b", "2026-11-28")] }] }], new Date("2026-12-05"));
    expect(rows.map((row) => row.url)).toEqual(["https://paper.example/b", "https://paper.example/a"]);
  });
  it("fills the two study slots from two sites when another site's story is read (production, 5 Dec: one site could fill both)", () => {
    const pages = ["https://www.techrepublic.com/a", "https://techrepublic.com/b", "https://www.theverge.com/c"].map((url) => ({ url }));
    expect(bySite(pages).slice(0, 2).map((page) => page.url)).toEqual(["https://www.techrepublic.com/a", "https://www.theverge.com/c"]);
  });
});
