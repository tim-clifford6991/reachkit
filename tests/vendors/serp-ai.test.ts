// What each search and AI answer reserves and settles, and a task the clock lost is not bought twice.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cappedCostContext,
  envelope,
  fakeCostContext,
  setEnvFixture,
  stubVendorFetch,
  taskCreated,
  taskInQueue,
} from "./harness.ts";

let serp: typeof import("../../src/lib/vendors/dataforseo/serp.ts");
let ai: typeof import("../../src/lib/vendors/dataforseo/ai.ts");
let constants: typeof import("../../src/lib/config/constants.ts");

beforeAll(async () => {
  setEnvFixture();
  serp = await import("../../src/lib/vendors/dataforseo/serp.ts");
  ai = await import("../../src/lib/vendors/dataforseo/ai.ts");
  constants = await import("../../src/lib/config/constants.ts");
});

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function organic(position: number, domain: string): unknown {
  return { type: "organic", rank_group: position, domain, url: `https://${domain}/p`, title: `${domain} page` };
}

/** The `ai_overview` item as the vendor documents it: `references` live on
 *  the element children, and `asynchronous_ai_overview` says which surface
 *  the overview came from. */
function aiOverviewItem(opts: { async: boolean; domains: string[] }): unknown {
  return {
    type: "ai_overview",
    asynchronous_ai_overview: opts.async,
    markdown: "The best options are …",
    items: [
      {
        type: "ai_overview_element",
        references: opts.domains.map((domain) => ({ domain, url: `https://${domain}/cited`, title: domain })),
      },
    ],
  };
}

/** Whose purchase these calls are (#75). A site rather than a domain: the
 *  paid battery is the call site the per-site key exists for, and the free
 *  path's own shape is asserted in `cache-scope.test.ts`. */
const SCOPE = { site: "site-1" } as const;

/** §6.4's SERP window, as the caller now passes it — read from the pin and
 *  never written down. A function because `constants` is imported inside
 *  `beforeAll`, after the environment fixture is in place. The weekly
 *  re-check's own window is asserted where the exception lives. */
const WINDOW = (): number => constants.CACHE_WINDOWS_D.serp;

describe('BUILD §6.2 — "the free AI matrix rides here at 0¢ extra": one call, one ledger row, both halves', () => {
  it("parseSerp keeps an unresolved wrapper row in place", () => {
    const goto = "https://google.com/goto?url=CAESmQEBk1Nw";
    const [parsed] = serp.parseSerp({
      items: [
        { type: "organic", rank_group: 1, domain: "google.com", url: goto, title: "Baker Jobs - SEEK", website_name: "SEEK" },
        { type: "organic", rank_group: 2, domain: "google.com", url: goto, title: "Bakers Delight", breadcrumb: "https://www.bakersdelight.com.au › products" },
        organic(3, "rival-one.com"),
        { type: "local_pack", domain: "google.com", url: goto, title: "A bakery" },
        { type: "ai_overview", items: [{ references: [{ domain: "google.com", url: goto, source: "SEEK" }, { domain: "rival-one.com", url: "https://rival-one.com/cited" }] }] },
      ],
    })!;
    expect(parsed!.organic).toEqual([
      { position: 1, domain: "", url: goto, title: "Baker Jobs - SEEK", unresolved: true },
      { position: 2, domain: "bakersdelight.com.au", url: goto, title: "Bakers Delight" },
      { position: 3, domain: "rival-one.com", url: "https://rival-one.com/p", title: "rival-one.com page" },
    ]);
    expect(parsed!.localPack).toEqual([{ title: "A bakery", domain: "", unresolved: true }]);
    expect(parsed!.aiOverview.referenceDomains).toEqual(["", "rival-one.com"]);
  });
});

describe("DECISIONS 2026-09-03 (ADR-094) — `load_async_ai_overview` is the BUILD §6.4 never-list's one admitted exception", () => {
  it("a flagged call is never served an unflagged SERP from cache — the flag is in the cache key", async () => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, calls } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(calls[0]?.cacheKey).not.toBe(calls[1]?.cacheKey);
  });
});

describe("ADR-094 decision 3a — a flagged call reserves the surcharge and settles the vendor's documented charge", () => {
  const base = () => constants.PRICE_BOOK.SERP_LIVE_C * (1 + constants.PRICE_BOOK.SERP_REPAIR_PAGES);
  const surcharged = () => constants.PRICE_BOOK.SERP_LIVE_C * (constants.ASYNC_AIO_SURCHARGE_MULTIPLIER + constants.PRICE_BOOK.SERP_REPAIR_PAGES);

  it("reserves the surcharge-inclusive price before the call", async () => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, calls } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });

    expect(calls[0]?.costCents).toBe(surcharged());
    expect(calls[0]?.settleCents).toBeTypeOf("function");
  });

  it("settles the surcharge when the response carries an asynchronous AI Overview", async () => {
    stubVendorFetch(() => envelope({ items: [organic(1, "a.com"), aiOverviewItem({ async: true, domains: ["a.com"] })] }));
    const { ctx, ledgered } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });

    expect(ledgered).toEqual([surcharged()]);
  });

  it.each([
    ["the ai_overview element is absent", [organic(1, "a.com")]],
    ["the ai_overview element carries asynchronous_ai_overview: false", [organic(1, "a.com"), aiOverviewItem({ async: false, domains: ["a.com"] })]],
  ])("settles the base price when %s — the vendor refunds the extra charge", async (_name, items) => {
    stubVendorFetch(() => envelope({ items }));
    const { ctx, ledgered } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });

    expect(ledgered).toEqual([base()]);
  });

  it("issue 1357: an unflagged read's asynchronous AI Overview with no sources is unread; a flagged one is not", async () => {
    stubVendorFetch(() => envelope({ items: [organic(1, "a.com"), aiOverviewItem({ async: true, domains: [] })] }));
    const ask = async (loadAsyncAiOverview: boolean) => {
      const result = await serp.serpOrganic(fakeCostContext().ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview, scope: SCOPE, freshnessDays: WINDOW() });
      if (result.kind === "unmeasured") throw new Error("expected a SERP");
      return result.value.aiOverview.unread;
    };
    expect(await ask(false)).toBe(true);
    expect(await ask(true)).toBeUndefined();
  });

  it("the standard queue's base price is the pinned standard rate, not the live one", async () => {
    stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [] })));
    const { ctx, calls } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    await pending;

    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK.SERP_STD_C * (1 + constants.PRICE_BOOK.SERP_REPAIR_PAGES));
  });
});

describe("owner B2 — a page's own search is read deeper, billed per page of ten", () => {
  it("asks the vendor for depth 100, reserves ten pages and one surcharge, and is never served a ten-deep read", async () => {
    const stub = stubVendorFetch(() => envelope({ items: [organic(64, "content.example.com")] }));
    const { ctx, calls, ledgered } = fakeCostContext();
    const args = { locale: { country: "US", language: "en" }, query: "water heater repair", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() } as const;
    await serp.serpOrganic(ctx, { ...args, depth: 100 });
    await serp.serpOrganic(ctx, args);

    expect(stub.tasks.map((task) => task.depth)).toEqual([100, 10]);
    const base = constants.PRICE_BOOK.SERP_LIVE_C;
    expect(calls[0]?.costCents).toBeCloseTo(base * (10 + constants.ASYNC_AIO_SURCHARGE_MULTIPLIER - 1 + constants.PRICE_BOOK.SERP_REPAIR_PAGES), 9);
    // No asynchronous overview came back, so the surcharge is refunded.
    expect(ledgered[0]).toBeCloseTo(base * (10 + constants.PRICE_BOOK.SERP_REPAIR_PAGES), 9);
    expect(calls[0]?.cacheKey).not.toBe(calls[1]?.cacheKey);
  });
});

describe('BUILD §6.4 — "Everything scheduled = standard queue": task_post, then poll task_get', () => {
  it("an ask the clock lost does not lose the task: it is asked again and measured", async () => {
    const stub = stubVendorFetch((_request, index) => {
      if (index === 0) return taskCreated();
      if (index === 1) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      return envelope({ items: [organic(1, "rival-one.com")] });
    });
    vi.useFakeTimers();
    const pending = serp.serpOrganic(fakeCostContext().ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    expect((await pending).kind).toBe("measured");
    expect(stub.requests).toHaveLength(3);
  });

  it("gives up at the pinned deadline with `unmeasured / undeterminable`, never a hang and never a throw", async () => {
    stubVendorFetch((request, index) => (index === 0 ? taskCreated() : taskInQueue()));
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await vi.advanceTimersByTimeAsync((constants.VENDOR.stdQueueDeadlineMin + 1) * 60 * 1000);
    const result = await pending;

    expect(result.kind).toBe("unmeasured");
    if (result.kind !== "unmeasured") throw new Error("unreachable");
    expect(result.reason).toBe("undeterminable");
  });

  it("a task_post the vendor did not accept is `unmeasured`, and no poll is issued", async () => {
    const stub = stubVendorFetch(() => envelope(undefined, 40501));
    const { ctx } = fakeCostContext();
    const result = await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(result.kind).toBe("unmeasured");
    expect(stub.requests).toHaveLength(1);
  });
});

describe("BUILD §6.2 — the paid battery's two engines and their pinned prices", () => {
  it.each([
    ["live", "AI_MODE_LIVE_C"],
    ["std", "AI_MODE_STD_C"],
  ] as const)("aiMode in %s mode reserves PRICE_BOOK.%s", async (mode, pin) => {
    stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [] })));
    const { ctx, calls } = fakeCostContext();
    vi.useFakeTimers();
    const pending = ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode, scope: SCOPE });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    await pending;

    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK[pin]);
  });

  it("llmScraper reserves PRICE_BOOK.CHATGPT_SCRAPE_STD_C and reads `sources`, not `search_results`", async () => {
    const stub = stubVendorFetch((request, index) =>
      index === 0
        ? taskCreated()
        : envelope({
            items: [
              {
                markdown: "ChatGPT's answer …",
                search_results: [{ domain: "retrieved-not-cited.com" }],
                sources: [{ domain: "cited-one.com" }, { url: "https://cited-two.com/page" }],
              },
            ],
          })
    );
    const { ctx, calls } = fakeCostContext();
    vi.useFakeTimers();
    const pending = ai.llmScraper(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", scope: SCOPE });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    const result = await pending;

    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK.CHATGPT_SCRAPE_STD_C);
    expect(stub.requests[0]?.url).toContain("/v3/ai_optimization/chat_gpt/llm_scraper/task_post");
    expect(result.kind).toBe("measured");
    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value.citedDomains).toEqual(["cited-one.com", "cited-two.com"]);
    expect(result.value.citedDomains).not.toContain("retrieved-not-cited.com");
    const { unusable } = calls[0] as { unusable?: (payload: unknown) => boolean };
    expect([unusable?.([{ answered: true, text: "cut short by the parser before", citedDomains: [] }]), unusable?.([result.value])]).toEqual([true, false]);
  });

  it("parseLlmScraper keeps every item's text and `sources`, the distinct fan-outs and every retrieved page, and cites only `sources`", () => {
    const [answer] = ai.parseLlmScraper({
      items: [
        {
          markdown: "## Top tools",
          fan_out_queries: ["best crm for agencies", "  best crm for agencies ", "crm pricing compared"],
          search_results: [
            { url: "https://cited-one.test/guide" },
            { url: "https://retrieved-a.test/a" },
            { url: "https://retrieved-b.test/b" },
            { url: "https://retrieved-c.test/c" },
          ],
          sources: [{ domain: "cited-one.test", url: "https://cited-one.test/guide" }],
        },
        { markdown: "1. Cited Two", sources: [{ url: "https://cited-two.test/page" }] },
      ],
    }) ?? [];

    expect(answer?.text).toBe("## Top tools\n\n1. Cited Two");
    expect(answer?.fanOuts).toEqual(["best crm for agencies", "crm pricing compared"]);
    expect(answer?.retrievedUrls).toHaveLength(4);
    expect(answer?.citedUrls).toEqual(["https://cited-one.test/guide", "https://cited-two.test/page"]);
    expect(answer?.citedDomains).toEqual(["cited-one.test", "cited-two.test"]);
  });
});

describe("BUILD §6.5 — a cap-skipped SERP or AI call is `not_attempted`", () => {
  it("serpOrganic under a spent cap never reaches the vendor", async () => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    const { ctx } = cappedCostContext();
    const result = await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });

    expect(result.kind).toBe("unmeasured");
    if (result.kind !== "unmeasured") throw new Error("unreachable");
    expect(result.reason).toBe("not_attempted");
    expect(stub.requests).toHaveLength(0);
  });
});
