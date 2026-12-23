// tests/vendors/serp-ai.test.ts — serpOrganic, aiMode and llmScraper:
// BUILD §6.2's AI-visibility ruling, BUILD §6.3's closed list, BUILD §6.4's
// never-list and standard-queue rule, BUILD §6.5's seam (issue #23).
//
// The rows that matter for money are here: the AI Overview rides inside the
// organic SERP at 0¢ extra, `load_async_ai_overview` reaches the wire on
// exactly one function and only as the caller decided it (DECISIONS
// 2026-09-03 / ADR-094), a flagged call reserves the surcharge and settles
// the vendor's documented charge from the response, and the free path makes
// zero AI-Optimization calls.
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
  it("a SERP carrying organic results and an ai_overview yields both in one SerpResult, billed once at the SERP price", async () => {
    const stub = stubVendorFetch(() =>
      envelope({ items: [organic(1, "rival-one.com"), organic(2, "rival-two.com"), aiOverviewItem({ async: false, domains: ["rival-one.com", "wikipedia.org"] })] })
    );
    const { ctx, ledgered } = fakeCostContext();
    const result = await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(stub.requests).toHaveLength(1);
    expect(ledgered).toEqual([constants.PRICE_BOOK.SERP_LIVE_C]);
    expect(result.kind).toBe("measured");
    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value.organic).toEqual([
      { position: 1, domain: "rival-one.com", url: "https://rival-one.com/p", title: "rival-one.com page" },
      { position: 2, domain: "rival-two.com", url: "https://rival-two.com/p", title: "rival-two.com page" },
    ]);
    expect(result.value.aiOverview).toEqual({
      present: true,
      asynchronousAiOverview: false,
      referenceDomains: ["rival-one.com", "wikipedia.org"],
      referenceUrls: ["https://rival-one.com/cited", "https://wikipedia.org/cited"],
      text: "The best options are …",
    });
  });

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

  it("reads the SERP's People also ask and related searches on every read, under the search's one key (D61)", async () => {
    stubVendorFetch(() =>
      envelope({
        items: [
          organic(1, "rival-one.com"),
          { type: "people_also_ask", items: [{ type: "people_also_ask_element", title: "What is a CRM used for?" }, { type: "people_also_ask_element" }] },
          { type: "related_searches", items: ["crm for small business", "free crm"] },
        ],
      })
    );
    const { ctx, calls } = fakeCostContext();
    const args = { query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW(), locale: { country: "US", language: "en" } } as const;
    const result = await serp.serpOrganic(ctx, args);
    await serp.serpOrganic(ctx, args);

    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value.peopleAlsoAsk).toEqual(["What is a CRM used for?"]);
    expect(result.value.relatedSearches).toEqual(["crm for small business", "free crm"]);
    expect(calls[0]!.cacheKey).toBe(calls[1]!.cacheKey);
  });

  it('a SERP Google served no AI answer on is `present: false` — a muted cell, never a miss', async () => {
    stubVendorFetch(() => envelope({ items: [organic(1, "rival-one.com")] }));
    const { ctx } = fakeCostContext();
    const result = await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });

    expect(result.kind).toBe("measured");
    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value.aiOverview).toEqual({ present: false, asynchronousAiOverview: false, referenceDomains: [] });
  });

  it("an empty SERP — no organic rows and no AI answer — is the `zero` arm, never `unmeasured`", async () => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx } = fakeCostContext();
    const result = await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "a search nobody serves", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(result.kind).toBe("zero");
    if (result.kind !== "zero") throw new Error("unreachable");
    expect(result.value).toEqual(serp.EMPTY_SERP);
  });
});

describe("DECISIONS 2026-09-03 (ADR-094) — `load_async_ai_overview` is the BUILD §6.4 never-list's one admitted exception", () => {
  it.each([true, false])("serpOrganic sends the caller's own decision (%s) explicitly, never omitting the field", async (flag) => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    const { ctx } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: flag, scope: SCOPE, freshnessDays: WINDOW() });

    expect(stub.tasks[0]).toHaveProperty("load_async_ai_overview", flag);
  });

  it("no other endpoint's request body carries the field, under either mode", async () => {
    const stub = stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [] })));
    const { ctx } = fakeCostContext();
    await ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", scope: SCOPE });

    expect(stub.tasks).not.toHaveLength(0);
    for (const task of stub.tasks) {
      expect(task).not.toHaveProperty("load_async_ai_overview");
    }
  });

  it("a flagged call is never served an unflagged SERP from cache — the flag is in the cache key", async () => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, calls } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: true, scope: SCOPE, freshnessDays: WINDOW() });
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(calls[0]?.cacheKey).not.toBe(calls[1]?.cacheKey);
  });

  it("mode is not in the cache key — live and standard return the same SERP", async () => {
    stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [] })));
    const { ctx, calls } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    await pending;
    vi.useRealTimers();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(calls[0]?.cacheKey).toBe(calls[1]?.cacheKey);
  });
});

describe("ADR-094 decision 3a — a flagged call reserves the surcharge and settles the vendor's documented charge", () => {
  const base = () => constants.PRICE_BOOK.SERP_LIVE_C;
  const surcharged = () => base() * constants.ASYNC_AIO_SURCHARGE_MULTIPLIER;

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

  it("an unflagged call reserves the base price and supplies no settlement closure", async () => {
    stubVendorFetch(() => envelope({ items: [organic(1, "a.com"), aiOverviewItem({ async: true, domains: ["a.com"] })] }));
    const { ctx, calls, ledgered } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });

    expect(calls[0]?.costCents).toBe(base());
    expect(calls[0]?.settleCents).toBeUndefined();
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

    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK.SERP_STD_C);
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
    expect(calls[0]?.costCents).toBeCloseTo(base * (10 + constants.ASYNC_AIO_SURCHARGE_MULTIPLIER - 1), 9);
    // No asynchronous overview came back, so the surcharge is refunded.
    expect(ledgered[0]).toBeCloseTo(base * 10, 9);
    expect(calls[0]?.cacheKey).not.toBe(calls[1]?.cacheKey);
  });
});

describe("issue 1352 — a queued read somebody is waiting for", () => {
  const waited = () => ({
    locale: { country: "US", language: "en" } as const,
    query: "best crm",
    mode: "std" as const,
    priority: "high" as const,
    pollMs: constants.VENDOR.waitedQueuePollIntervalS * 1000,
    scope: SCOPE,
    freshnessDays: WINDOW(),
  });

  it("is posted at the queue's high priority, reserves that price, and is collected at its own poll", async () => {
    const stub = stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [organic(1, "rival-one.com")] })));
    const { ctx, calls } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { ...waited(), loadAsyncAiOverview: true });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.waitedQueuePollIntervalS * 1000);
    const result = await pending;

    expect(result.kind).toBe("measured");
    expect(stub.tasks[0]?.priority).toBe(2);
    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK.SERP_STD_HIGH_C * constants.ASYNC_AIO_SURCHARGE_MULTIPLIER);
  });

  it("an ask the clock lost does not lose the task: it is asked again and measured", async () => {
    const stub = stubVendorFetch((request, index) => {
      if (request.url.includes("task_post")) return taskCreated();
      if (index === 1) {
        const error = new Error("The operation was aborted due to timeout");
        error.name = "TimeoutError";
        throw error;
      }
      return envelope({ items: [organic(1, "rival-one.com")] });
    });
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { ...waited(), loadAsyncAiOverview: false });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.waitedQueuePollIntervalS * 1000 * 2);
    const result = await pending;

    expect(stub.requests).toHaveLength(3);
    expect(result.kind).toBe("measured");
  });
});

describe('BUILD §6.4 — "Everything scheduled = standard queue": task_post, then poll task_get', () => {
  it("posts the task, polls until the queue completes it, and returns the completed result", async () => {
    const stub = stubVendorFetch((request, index) => {
      if (index === 0) return taskCreated("queued-task-7");
      if (index === 1) return taskInQueue("queued-task-7");
      return envelope({ items: [organic(1, "rival-one.com")] });
    });
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();
    const pending = serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 3);
    const result = await pending;

    expect(stub.requests[0]?.url).toContain("/v3/serp/google/organic/task_post");
    expect(stub.requests[1]?.url).toContain("/v3/serp/google/organic/task_get/advanced/queued-task-7");
    expect(stub.requests[1]?.method).toBe("GET");
    expect(result.kind).toBe("measured");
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

describe('BUILD §6.2/§6.3 — "The free path makes zero AI Optimization API calls"', () => {
  it.each(["aiMode", "llmScraper"] as const)("%s under a FREE context refuses without reaching the vendor", async (name) => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, calls } = fakeCostContext("FREE");
    const result = name === "aiMode" ? await ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "x", mode: "live", scope: SCOPE }) : await ai.llmScraper(ctx, { locale: { country: "US", language: "en" }, query: "x", mode: "std", scope: SCOPE });

    expect(result.kind).toBe("unmeasured");
    if (result.kind !== "unmeasured") throw new Error("unreachable");
    expect(result.reason).toBe("not_attempted");
    // Not a throw (BUILD §6.5: caps degrade, never throw), and not a call:
    // neither the vendor nor the ledger is touched.
    expect(stub.requests).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it.each(["DEEP", "WEEK"] as const)("aiMode runs under a %s context", async (cap) => {
    const stub = stubVendorFetch(() => envelope({ items: [aiOverviewItem({ async: false, domains: ["rival-one.com"] })] }));
    const { ctx } = fakeCostContext(cap);
    const result = await ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", scope: SCOPE });

    expect(stub.requests).toHaveLength(1);
    expect(result.kind).toBe("measured");
    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value).toEqual({ answered: true, text: "The best options are …", citedDomains: ["rival-one.com"], citedUrls: ["https://rival-one.com/cited"] });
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

  /** One standard-queue AI Mode ask whose `task_post` says what it cost. */
  async function askStd(postCostUsd: number | undefined): Promise<unknown[][]> {
    const cost = postCostUsd === undefined ? {} : { cost: postCostUsd };
    stubVendorFetch((request) => {
      if (!request.url.includes("task_post")) return envelope({ items: [] });
      return { tasks: [{ id: "task-id-fixture", status_code: 20100, status_message: "Task Created.", ...cost, result: null }] };
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();
    const pending = ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", scope: SCOPE });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    await pending;
    return warn.mock.calls;
  }

  it("a call the vendor charged more for than the price book ledgered logs the mismatch (issue 1203)", async () => {
    const charged = constants.PRICE_BOOK.AI_MODE_STD_C * 2;
    const warned = await askStd(charged / 100);

    expect(warned).toHaveLength(1);
    expect(JSON.parse(String(warned[0]?.[0]))).toEqual({
      event: "vendor_cost_mismatch",
      source: "serp/google/ai_mode",
      ledgeredCents: constants.PRICE_BOOK.AI_MODE_STD_C,
      vendorCents: charged,
    });
  });

  it("a call the vendor charged the price book's figure for, or gave no figure for, logs nothing", async () => {
    expect(await askStd(constants.PRICE_BOOK.AI_MODE_STD_C / 100)).toHaveLength(0);
    vi.restoreAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await askStd(undefined)).toHaveLength(0);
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

  it("parseLlmScraper leaves both absent, never `[]`, on an item that carries neither list", () => {
    const [answer] = ai.parseLlmScraper({ items: [{ markdown: "An answer.", sources: [{ url: "https://cited-one.test/" }] }] }) ?? [];

    expect(answer).toBeDefined();
    expect(answer).not.toHaveProperty("fanOuts");
    expect(answer).not.toHaveProperty("retrievedUrls");
  });

  it("parseLlmScraper caps what it keeps, and parseAiMode keeps neither", () => {
    const many = Array.from({ length: 30 }, (_, i) => i);
    const [chatgpt] = ai.parseLlmScraper({
      items: [
        {
          markdown: "An answer.",
          fan_out_queries: many.map((i) => `search ${i}`),
          search_results: many.map((i) => ({ url: `https://retrieved-${i}.test/` })),
        },
      ],
    }) ?? [];
    const [aiMode] = ai.parseAiMode({ items: [aiOverviewItem({ async: false, domains: ["cited-one.test"] })] }) ?? [];

    expect(chatgpt?.fanOuts).toHaveLength(constants.AI_FAN_OUTS_MAX);
    expect(chatgpt?.retrievedUrls).toHaveLength(constants.AI_RETRIEVED_MAX);
    expect(aiMode).not.toHaveProperty("fanOuts");
    expect(aiMode).not.toHaveProperty("retrievedUrls");
  });

  it("an engine that gave no answer is the `zero` arm carrying `answered: false`", async () => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx } = fakeCostContext();
    const result = await ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", scope: SCOPE });

    expect(result.kind).toBe("zero");
    if (result.kind !== "zero") throw new Error("unreachable");
    expect(result.value).toEqual({ answered: false, text: "", citedDomains: [] });
  });

  it("llmScraper has no live surface: it is standard-queue only, at the vendor and in the type", async () => {
    const stub = stubVendorFetch((request, index) => (index === 0 ? taskCreated() : envelope({ items: [] })));
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();
    const pending = ai.llmScraper(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", scope: SCOPE });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);
    await pending;

    for (const request of stub.requests) expect(request.url).not.toContain("/live");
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

describe("BUILD §6.3a — every SERP and AI call is fixed to the pinned locale and depth 10", () => {
  it("the organic SERP task carries SERP_LOCATION and depth 10, and the AI surfaces carry the locale without a depth", async () => {
    const stub = stubVendorFetch((request) => (request.url.includes("task_post") ? taskCreated() : envelope({ items: [] })));
    const { ctx } = fakeCostContext();
    await serp.serpOrganic(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", loadAsyncAiOverview: false, scope: SCOPE, freshnessDays: WINDOW() });
    await ai.aiMode(ctx, { locale: { country: "US", language: "en" }, query: "best crm", mode: "live", scope: SCOPE });

    const [serpTask, aiTask] = stub.tasks;
    expect(serpTask).toMatchObject({
      location_name: "United States",
      language_code: "en",
      depth: 10,
    });
    expect(aiTask).toMatchObject({
      location_name: "United States",
      language_code: "en",
    });
    // The vendor rejects unknown fields on the AI surfaces, which have no
    // `depth` parameter — so the key is stripped there, not set to 10.
    expect(aiTask).not.toHaveProperty("depth");
  });
});
