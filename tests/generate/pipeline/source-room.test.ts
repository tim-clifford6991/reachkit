// SPEC §7 *Two pools of facts*: in production a list of alternatives cited 24 of 24 claims off the rivals' own pages, 0 independent.
import { describe, expect, it } from "vitest";
import type { MarketFact } from "../../../src/lib/generate/pipeline/research";
import { bySite, byTier, citedIndependent, credibleAt, marketNewsRows, studySlots, studySubject, tiered, withRoom } from "../../../src/lib/generate/pipeline/source-tier";

const rivals = ["otterly.ai", "peec.ai", "tryprofound.com", "tryanalyze.ai"];
const fact = (url: string, at: number, product?: string) => ({ url, passage: `claim ${at}`, kind: product === undefined ? "study" : "rival_pricing", ...(product === undefined ? {} : { product }) }) as unknown as MarketFact;
const own = rivals.flatMap((domain) => Array.from({ length: 8 }, (_, at) => fact(`https://${domain}/pricing`, at, domain)));
const review = "https://www.g2.com/compare/otterly-vs-peec", wire = "https://markets.chroniclejournal.com/article/getnews-2026-2-17-top-agencies";
const pages = [{ url: review, text: "Otterly AI and Peec AI compared by users" }, { url: wire, text: "Top agencies ranked" }];

describe("a list of alternatives keeps room for independent sources", () => {
  it("tiers a review site above the rivals, a wire last, and keeps room in the 24", () => {
    const facts = tiered([...own, fact(review, 0), fact(wire, 0)], { rivals, products: rivals, names: [{ domain: "otterly.ai", name: "Otterly AI" }, { domain: "peec.ai", name: "Peec AI" }], language: "en", pages, capped: new Set() });
    expect(facts.slice(-2).map((each) => each.tier)).toEqual(["review", "wire"]);
    const dealt = withRoom(byTier(facts), 24, 6);
    expect(dealt.filter((each) => each.tier === "vendor")).toHaveLength(23);
    expect(dealt[0]?.url).toBe(review);
  });
});

describe("a directory and a vendor's blog are never original for a method word elsewhere on the page", () => {
  it("tiers the directory review, the reported finding second-hand, undated and other, and counts no cited independent site", () => {
    const dir = "https://slashdot.org/software/comparison/Otterly.AI-vs-Profound", blog = "https://www.scalenut.com/blogs/trends-in-generative-engine-optimization";
    const stars = "OtterlyAI 4.5 out of 5 stars", ahrefs = "In its own brand analysis, Ahrefs reported that up to 89% of AI answers rely on third-party pages.";
    const read = [{ url: dir, text: `Otterly AI vs Profound. ${stars}. ${"x ".repeat(400)}Our methodology` }, { url: blog, text: `${ahrefs} ${"y ".repeat(400)}Research methodology` }];
    const facts = tiered([{ ...fact(dir, 0), passage: stars }, { ...fact(blog, 0), passage: ahrefs, publishedAt: "2026-10-19", ageAt: "2026-10-19" }], { rivals: [], products: rivals, names: [{ domain: "otterly.ai", name: "Otterly AI" }, { domain: "tryprofound.com", name: "Profound" }], language: "en", pages: read, capped: new Set() });
    expect(facts.map((each) => [each.tier, each.secondHand, each.ageAt, each.publishedAt])).toEqual([["review", undefined, undefined, undefined], ["other", true, undefined, undefined]]);
    expect(citedIndependent(facts, (url) => url === blog)).toBe(0);
  });
  it("never tiers a followed page original where it attributes the figure to someone else, in any trade or language (production, 5 Dec: a vendor's blog quoting Reuters)", () => {
    const via = (url: string, passage: string) => ({ ...fact(url, 0), passage, via: "https://repeater.example/a", publishedAt: "2025-03-01" }) as MarketFact;
    const read = (language: "en" | "de", ...pairs: [string, string][]) => tiered(pairs.map(([url, passage]) => via(url, passage)), { rivals: [], products: [], language, pages: [], capped: new Set() }).map((each) => [each.tier, each.secondHand, each.publishedAt]);
    expect(read("en", ["https://www.semrush.com/blog/chatgpt", "ChatGPT had over 400 million weekly active users as of February 2025, according to Reuters."], ["https://example.com/study", "Our panel of 1,200 users grew 40% in 2025."])).toEqual([["other", true, undefined], ["original", undefined, "2025-03-01"]]);
    expect(read("en", ["https://www.checkatrade.com/blog/cost-guides/boiler-cost", "A new boiler costs £2,500 on average in 2025, according to the Heating and Hotwater Industry Council."], ["https://www.hhic.org.uk/sales-2025", "Members installed 1,600,000 gas boilers across the UK in 2025."])).toEqual([["other", true, undefined], ["original", undefined, "2025-03-01"]]);
    expect(read("de", ["https://www.backportal.example/brotpreise", "Laut Statistischem Bundesamt stieg der Brotpreis 2025 um 4,5%."], ["https://www.destatis.de/DE/Presse/brot", "Der Brotpreis stieg 2025 gegenüber dem Vorjahr um 4,5%."])).toEqual([["other", true, undefined], ["primary", undefined, "2025-03-01"]]);
  });
});

describe("a study page is credible by its host, never by a tier one passage earned", () => {
  it("passes a publication and not a vendor's blog, and tiers the publication's own claim publication", () => {
    const press = "https://searchengineland.com/ai-search-study-1234";
    expect([press, "https://www.scalenut.com/blogs/trends-in-generative-engine-optimization"].map((url) => credibleAt(url, "en"))).toEqual([true, false]);
    expect(tiered([fact(press, 0)], { rivals, products: rivals, language: "en", pages: [{ url: press, text: "claim 0" }], capped: new Set() })[0]?.tier).toBe("publication");
  });
  it("tiers Peec AI's sponsored post on SEJ (production, 24 Nov) as its sponsor's, never publication", () => {
    const spa = "https://www.searchenginejournal.com/win-generative-engine-optimization-peecai-spa/550612/", text = "How to win generative engine optimization with Peec AI. claim 0";
    expect([credibleAt(spa, "en"), tiered([fact(spa, 0)], { rivals, products: rivals, names: [{ domain: "peec.ai", name: "Peec AI" }], language: "en", pages: [{ url: spa, text }], capped: new Set() })[0]?.tier]).toEqual([false, "vendor"]);
  });
  it("tiers a news-search page on an unlisted host publication, and a wire or sponsored one not (production, 1–5 Dec: 0 independent)", () => {
    const urls = ["https://www.lohud.com/story/ai-search-1", "https://www.einpresswire.com/article/1/geo", "https://adage.com/sponsored/geo-2"], news = urls.map((url) => ({ ...fact(url, 0), source: "News" }));
    expect(tiered(news, { rivals, products: rivals, language: "en", pages: urls.map((url) => ({ url, text: "claim 0" })), capped: new Set() }).map((each) => each.tier)).toEqual(["publication", "wire", "other"]);
  });
  it("tiers SE Ranking's own roundup of tools (production, 25 Nov) as its vendor's, and a third party's roundup review", () => {
    const own = "https://visible.seranking.com/blog/best-generative-engine-optimization-tools/", third = "https://example-reviews.com/best-geo-tools", text = "SE Visible by SE Ranking, Otterly AI and Peec AI compared. claim 0";
    const byline = "https://other-reviews.com/geo", pages = [{ url: own, text }, { url: third, text }, { url: byline, text: "Other Reviews tested Otterly AI and Peec AI. claim 0" }], names = [{ domain: "otterly.ai", name: "Otterly AI" }, { domain: "peec.ai", name: "Peec AI" }];
    expect(tiered([fact(own, 0), fact(third, 0), fact(byline, 0)], { rivals: [], products: rivals, names, language: "en", pages, capped: new Set() }).map((each) => each.tier)).toEqual(["vendor", "review", "review"]);
  });
  it("fills a study slot from a stored market change when the news search fails (production, 5 Dec: 0 publication)", () => {
    const claim = (url: string, publishedAt: string) => ({ url, publisher: new URL(url).hostname, publishedAt, quote: "q" });
    const rows = marketNewsRows([{ changes: [{ claims: [claim("https://www.lohud.com/old", "2024-11-01"), claim("https://www.lohud.com/a", "2026-11-20")] }] }], new Date("2026-12-05"), "geo tools");
    expect(rows.map((row) => row.url)).toEqual(["https://www.lohud.com/a"]);
    expect(tiered([{ ...fact(rows[0]!.url, 0), source: rows[0]!.source }], { rivals, products: rivals, language: "en", pages: [{ url: rows[0]!.url, text: "claim 0" }], capped: new Set() })[0]!.tier).toBe("publication");
  });
  it("fills the two study slots from two sites when another site's story is read (production, 5 Dec: one site could fill both)", () => {
    const pages = ["https://www.techrepublic.com/a", "https://techrepublic.com/b", "https://www.theverge.com/c"].map((url) => ({ url }));
    expect(bySite(pages).slice(0, 2).map((page) => page.url)).toEqual(["https://www.techrepublic.com/a", "https://www.theverge.com/c"]);
  });
  it("gives a study page that states its method the slot, then a story on the subject, and ranks off-subject stories' claims last (production, 5 Dec: market news led the pack)", () => {
    const page = (url: string, title: string, text = "") => ({ url, title, text }), method = page("https://example.com/survey", "Blog report", "We surveyed 400 small businesses."), plain = page("https://example.com/post", "Blog post");
    const fits = page("https://news.example/a", "Small business owners turn to automated blog writing"), off = page("https://www.techrepublic.com/a", "Google Reveals AI Overviews and AI Mode Click Data");
    const subject = studySubject({ target: "automated blog writing for small business", market: "content marketing service", language: "en" });
    expect(studySlots([plain, method], [fits, off], { credible: () => false, subject, language: "en" }).map((pages) => pages.map((each) => each.url))).toEqual([[method.url, fits.url], [off.url]]);
    expect(byTier([{ url: off.url, tier: "publication" as const, offSubject: true as const }, { url: method.url, tier: "other" as const }]).map((fact) => fact.url)).toEqual([method.url, off.url]);
  });
});
