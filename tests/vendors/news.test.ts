// tests/vendors/news.test.ts — SPEC §7 (owner, D48; issue 1259): the news
// search *current insights* reads.
//
// What the caller can observe: one live request, ten results deep, ledgered
// at the price book's figure; each result with the day the search dates it;
// and a result the search does not date is not a result.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { envelope, fakeCostContext, setEnvFixture, stubVendorFetch } from "./harness";
import { languagePack } from "../../src/lib/locale/language/index.ts";

let news: typeof import("../../src/lib/vendors/dataforseo/news.ts");
let constants: typeof import("../../src/lib/config/constants.ts");
let research: typeof import("../../src/lib/generate/pipeline/research.ts");

beforeAll(async () => {
  setEnvFixture();
  news = await import("../../src/lib/vendors/dataforseo/news.ts");
  constants = await import("../../src/lib/config/constants.ts");
  research = await import("../../src/lib/generate/pipeline/research.ts");
});
afterEach(() => vi.unstubAllGlobals());

const RESULT = {
  keyword: "ai answer visibility",
  items: [
    {
      type: "top_stories",
      items: [
        { type: "top_stories_element", source: "The Register", domain: "www.theregister.com", title: "Search changes again", url: "https://www.theregister.com/a", timestamp: "2026-10-02 07:15:00 +00:00" },
      ],
    },
    { type: "news_search", domain: "searchengineland.com", title: "AI Overviews now cite fewer sites", url: "https://searchengineland.com/b", time_published: "3 days ago", timestamp: "2026-09-30 23:40:00 +00:00" },
    // The same story twice is one result.
    { type: "news_search", domain: "searchengineland.com", title: "AI Overviews now cite fewer sites", url: "https://searchengineland.com/b", timestamp: "2026-09-30 23:40:00 +00:00" },
    // No date: nothing this search is bought for.
    { type: "news_search", domain: "undated.example", title: "Undated", url: "https://undated.example/c", timestamp: null },
  ],
};

describe("the news search returns dated results, in order, with who published them", () => {
  it("asks once, live, ten deep, at the price book's figure, and keeps only what it dates", async () => {
    const stub = stubVendorFetch(() => envelope(RESULT));
    const fake = fakeCostContext("DRAFT");
    const found = await news.serpNews(fake.ctx, { locale: { country: "US", language: "en" }, query: "ai answer visibility", scope: { site: "site-1" }, freshnessDays: constants.CACHE_WINDOWS_D.news, searchParam: "&tbs=qdr:m" });

    expect(stub.requests.map((request) => request.url)).toEqual(["https://api.dataforseo.com/v3/serp/google/news/live/advanced"]);
    expect(stub.tasks[0]).toEqual({
      keyword: "ai answer visibility",
      search_param: "&tbs=qdr:m",
      location_name: "United States",
      language_code: "en",
      depth: 10,
    });
    expect(fake.calls[0]).toMatchObject({ source: "serp/google/news", costCents: constants.PRICE_BOOK.NEWS_LIVE_C, freshnessDays: 1 });
    expect(fake.calls[0]?.cacheKey).toContain("site-1");
    expect(found.kind).toBe("measured");
    expect(found.kind === "measured" ? found.value : []).toEqual([
      { url: "https://www.theregister.com/a", domain: "theregister.com", title: "Search changes again", source: "The Register", publishedAt: "2026-10-02" },
      { url: "https://searchengineland.com/b", domain: "searchengineland.com", title: "AI Overviews now cite fewer sites", source: "searchengineland.com", publishedAt: "2026-09-30" },
    ]);
  });

  it("a search with no results is a measured nothing, and a shape it does not know is not a result", async () => {
    stubVendorFetch(() => envelope({ keyword: "x", items: null }));
    const none = await news.serpNews(fakeCostContext("DRAFT").ctx, { locale: { country: "US", language: "en" }, query: "x", scope: { site: "site-1" }, freshnessDays: 1, searchParam: "&tbs=qdr:w" });
    expect(none).toMatchObject({ kind: "zero", value: [] });
    expect(news.parseNews("not a result")).toBeUndefined();
  });

  const US = { country: "US", language: "en" } as const;
  // The weekly pass's form byte for byte, an insights page's month, and the study news for a SaaS, a trade and a German bakery.
  it.each<[string, () => Parameters<typeof news.serpNews>[1], string, string, RegExp | null]>([
    ["weekly", () => ({ query: "q", locale: US, scope: { site: "site-1" }, freshnessDays: 1, resolveRedirects: true, searchParam: "&tbs=qdr:w" }), "q", "w", /^q\|United States\|en\|site:site-1\|goto\|w$/],
    ["insights", () => research.newsReads({ siteId: "s", locale: US, recent: { searches: ["ai search optimization"] } })[0]!, "ai search optimization", "m", null],
    ...([[US, "leading competitor analysis tools for ai search optimization", "leading competitor analysis ai search optimization"], [US, "how much does an emergency plumber cost", "emergency plumber"], [{ country: "DE", language: "de" }, "Sauerteigbrot vom Bäcker", "sauerteigbrot bäcker"]] as const).map(([locale, target, keyword]) => [target, () => research.studyNews({ siteId: "s", locale, target, market: "x" }), keyword, "y", null] as [string, () => Parameters<typeof news.serpNews>[1], string, string, null]),
  ])("%s asks a windowed, resolved, ten-deep news search", async (target, read, keyword, window, key) => {
    const stub = stubVendorFetch(() => envelope(RESULT)), fake = fakeCostContext("DRAFT"), asked = read();
    await news.serpNews(fake.ctx, asked);
    expect(stub.tasks[0]).toEqual({ keyword, search_param: `&tbs=qdr:${window}`, resolve_goto_urls: true, location_name: asked.locale.country === "DE" ? "Germany" : "United States", language_code: asked.locale.language, depth: 10 });
    expect(fake.calls[0]?.cacheKey).toMatch(key ?? new RegExp(`\\|goto\\|${window}$`));
    if (window === "y") expect(research.researchSerps({ siteId: "s", locale: asked.locale, target, market: "x" }, 0)[1]).toMatchObject({ query: languagePack(asked.locale.language).studySearch(keyword), searchParam: asked.searchParam });
  });
});
