// tests/vendors/never-list.test.ts — WO-023 `## Test plan`, all 5 rows.
//
// Risk: high (money, data leaving the system — the only place the vendor
// credential is read, and the never-list is enforced by a function's
// *absence*). Mutation-tested (doctrine 0.13.2): every row below is
// written so that deleting or inverting the behaviour it names breaks it,
// and the never-list row in particular is written so that *adding* a
// forbidden export breaks it too — see this file's own header note on the
// probe recorded on the WO-023 return.
//
// Signature note (see `src/lib/vendors/dataforseo/index.ts`'s header,
// rule 4.2): this file is written to *current* BP-008 (amended by
// ADR-094), not to WO-023's own stale `## Interfaces`/`## Test plan` text.
// `serpOrganic`'s `loadAsyncAiOverview` is the never-list's one admitted
// exception — required, boolean, on that one function only — and rows 1
// and 5 below assert that shape rather than treating the flag as wholly
// forbidden.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { envelope, fakeCostContext, stubVendorFetch, taskCreated } from "./harness.ts";

// A complete, validly-shaped set of the bindings `env.ts` requires
// (BP-005, moved onto decision 6) — the same fixture shape
// `tests/db/clients.test.ts` and `tests/scan/free/admission-check.test.ts`
// use. None of these tests reach a real vendor (`tests/setup.ts` fails any
// test that tries); the fixture only needs to satisfy `env.ts`'s schema.
const ENV_FIXTURE: Record<string, string> = {
  DATABASE_URL: "postgresql://reachkit:reachkit@127.0.0.1:5432/reachkit_scratch",
  SUPABASE_URL: "http://127.0.0.1:3001",
  SUPABASE_ANON_KEY: "anon-key-fixture",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key-fixture",
  STRIPE_SECRET_KEY: "sk_test_fixture",
  STRIPE_WEBHOOK_SECRET: "whsec_fixture",
  STRIPE_PRICE_ID: "price_fixture",
  STRIPE_LIST_PRICE_ID: "price_list_fixture",
  RESEND_API_KEY: "re_fixture",
  MAIL_FROM: "hello@reachkit.example",
  DATAFORSEO_LOGIN: "dfs-login-fixture-do-not-leak",
  DATAFORSEO_PASSWORD: "dfs-password-fixture-do-not-leak",
  ANTHROPIC_API_KEY: "sk-ant-fixture",
  IP_HASH_SALT: "salt-fixture-salt-fixture-salt-fixture",
  KILL_SWITCH: "false",
  OWNER_EMAILS: "owner@example.com",
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  HOSTED_EDGE_CNAME_TARGET: "content.example.com",
};

let constants: typeof import("../../src/lib/config/constants.ts");
let dataforseo: typeof import("../../src/lib/vendors/dataforseo/index.ts");
let transport: typeof import("../../src/lib/vendors/dataforseo/transport.ts");

beforeAll(async () => {
  for (const [key, value] of Object.entries(ENV_FIXTURE)) process.env[key] = value;
  dataforseo = await import("../../src/lib/vendors/dataforseo/index.ts");
  transport = await import("../../src/lib/vendors/dataforseo/transport.ts");
  constants = await import("../../src/lib/config/constants.ts");
});

/**
 * The barrel's whole exported set. LLM Mentions is not bought (SPEC §6
 * decision of 2026-10-19), so it has no function here.
 */
const APPROVED_EXPORTS = [
  "aiMode",
  // SPEC §6, owner D49 (2026-10-05, issue 1270): Labs keyword overview,
  // for the search volume of a market's terms.
  "keywordOverview",
  "keywordSuggestions",
  "llmScraper",
  // SPEC §6, owner D67 (2026-10-07, issue 1318): the vendor's free list of
  // cities, for a business that serves one place.
  "placeLocation",
  "placeNames",
  "rankedKeywords",
  // SPEC §6 (2026-10-10, issue 1374): a page as a browser draws it, for a
  // site that serves an empty JavaScript shell.
  "renderedPage",
  // SPEC §7, owner D48 (2026-10-04, issue 1259): Google News, for *current
  // insights*.
  "serpNews",
  "serpOrganic",
] as const;

describe('BP-008 error behaviour — "The never-list is enforced by absence" (WO-023 test-plan row 1)', () => {
  it("the module's exported (runtime) function set is exactly the approved ones — nothing more, nothing fewer", () => {
    const keys = Object.keys(dataforseo).sort();
    expect(keys).toEqual([...APPROVED_EXPORTS].sort());
  });

  it("every export is a function", () => {
    for (const name of APPROVED_EXPORTS) {
      expect(typeof dataforseo[name]).toBe("function");
    }
  });
});

describe('BP-008 decision 1 — "a generic dataforseo(endpoint, params) with a runtime allow-list — rejected" (WO-023 test-plan row 2)', () => {
  it('no export is named "dataforseo", "call", "request" or "fetch" — the shape a runtime allow-list would take', () => {
    const keys = Object.keys(dataforseo);
    for (const forbidden of ["dataforseo", "call", "request", "fetch", "invoke", "run"]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  // Type-level (checked by `npm run typecheck`, never executed — the same
  // convention `tests/config/env.test.ts`'s `_nanoApiKeyRejectsUndefined`
  // uses). None of the six functions takes an endpoint-name argument, so
  // none can be called with one.
  function _noExportTakesAnEndpointName(): void {
    // @ts-expect-error — rankedKeywords's second argument has no `endpoint`
    // field; a generic-allow-list shape would compile here instead.
    void dataforseo.rankedKeywords(null as never, { endpoint: "labs/ranked_keywords", domain: "x", rows: 50 });
  }
  void _noExportTakesAnEndpointName;
});

// BP-008 error behaviour — never-list signatures (WO-023 test-plan row 1,
// mode-required row 5). Type-level witnesses only, checked by
// `npm run typecheck`, never executed — same convention
// `tests/config/env.test.ts`'s `_nanoApiKeyRejectsUndefined` uses, and kept
// at file scope (not inside a `describe`) for the same reason that file
// keeps them there: a `describe` housing only uncalled functions and no
// `it` is an empty suite and fails the run on its own.
{
  // Type-level witnesses: every forbidden shape below must be a compile
  // error (`@ts-expect-error`), which `npm run typecheck` enforces. A
  // signature that *did* admit one of these would make the directive
  // "unused" and fail typecheck on its own — see this file's header note.
  function _noSignatureAdmitsForbiddenArguments(): void {
    // depth — a SERP is read in whole pages of ten up to a hundred, and no
    // other function takes a depth at all.
    // @ts-expect-error — rankedKeywords admits no `depth`.
    void dataforseo.rankedKeywords(null as never, { domain: "x", rows: 50, depth: 20 });
    // @ts-expect-error — serpOrganic admits no depth past a hundred.
    void dataforseo.serpOrganic(null as never, { query: "x", mode: "std", loadAsyncAiOverview: false, locale: { country: "US", language: "en" }, scope: { site: "s" }, freshnessDays: 7, depth: 700 });

    // search operators — a raw query-operator string (site:, intitle:, etc.)
    // has no dedicated parameter anywhere on the six functions; the only
    // string arguments are `domain`, `seed` and `query`, and none accepts
    // an `operators` field.
    // @ts-expect-error — serpOrganic admits no `operators`.
    void dataforseo.serpOrganic(null as never, { query: "x", mode: "std", loadAsyncAiOverview: false, operators: "site:" });

    // clickstream flags — no function admits one.
    // @ts-expect-error — rankedKeywords admits no clickstream flag.
    void dataforseo.rankedKeywords(null as never, { domain: "x", rows: 50, clickstream: true });

    // load_async_ai_overview — admitted **only** on serpOrganic, as
    // `loadAsyncAiOverview` (camelCase, this module's own product-typed
    // argument, never the vendor's snake_case field name), and required.
    // Every other function still admits nothing of the kind.
    // @ts-expect-error — aiMode admits no loadAsyncAiOverview.
    void dataforseo.aiMode(null as never, { query: "x", mode: "std", loadAsyncAiOverview: false });
    // @ts-expect-error — keywordSuggestions admits no loadAsyncAiOverview.
    void dataforseo.keywordSuggestions(null as never, { seed: "x", rows: 50, loadAsyncAiOverview: false });
  }
  void _noSignatureAdmitsForbiddenArguments;

  // The positive half of the same row: serpOrganic's admitted exception is
  // required, not optional — omitting it is a compile error, same pattern
  // as `mode` (BP-008 decision 2, WO-023 test-plan row 5).
  function _loadAsyncAiOverviewIsRequiredOnServeOrganic(): void {
    // @ts-expect-error — loadAsyncAiOverview omitted.
    void dataforseo.serpOrganic(null as never, { query: "x", mode: "std" });
  }
  void _loadAsyncAiOverviewIsRequiredOnServeOrganic;
}

// BP-008 decision 2 — "mode is required, never defaulted" (WO-023 test-plan
// row 5). Type-level witnesses only; see the comment above this file's
// first such block for why these sit outside a `describe`.
{
  function _serpOrganicRequiresMode(): void {
    // @ts-expect-error — mode omitted.
    void dataforseo.serpOrganic(null as never, { query: "x", loadAsyncAiOverview: false });
  }
  void _serpOrganicRequiresMode;

  function _aiModeRequiresMode(): void {
    // @ts-expect-error — mode omitted.
    void dataforseo.aiMode(null as never, { query: "x" });
  }
  void _aiModeRequiresMode;

  function _llmScraperRequiresMode(): void {
    // @ts-expect-error — mode omitted.
    void dataforseo.llmScraper(null as never, { query: "x" });
  }
  void _llmScraperRequiresMode;
}

describe("every call is made in the site's own country and language, from a closed list, at depth 10 (SPEC §6, D66)", () => {
  const US = { country: "US", language: "en" } as const;
  const DE = { country: "DE", language: "de" } as const;
  const GB = { country: "GB", language: "en" } as const;

  it("buildRequest writes the vendor's name for the locale's country, its language, and depth 10", () => {
    const task = (locale: { country: "US" | "DE" | "GB"; language: "en" | "de" }) =>
      JSON.parse(transport.buildRequest({ path: "/v3/serp/google/organic/live/advanced", mode: "live", locale, fields: { keyword: "x" } }).body)[0];
    expect(task(US)).toMatchObject({ location_name: "United States", language_code: "en", depth: 10 });
    expect(task(DE)).toMatchObject({ location_name: "Germany", language_code: "de", depth: 10 });
    expect(task(GB)).toMatchObject({ location_name: "United Kingdom", language_code: "en", depth: 10 });
    // English pages in Germany: the results are asked in English, and the volumes are Germany's one stored set.
    const english = { country: "DE", language: "en" } as const;
    expect(task(english)).toMatchObject({ location_name: "Germany", language_code: "en" });
    expect(JSON.parse(transport.buildRequest({ path: "/v3/dataforseo_labs/google/keyword_overview/live", mode: "live", locale: english }).body)[0]).toMatchObject({ location_name: "Germany", language_code: "de" });
    expect([transport.localeCacheKey(english), transport.volumeCacheKey(english), transport.volumeCacheKey(DE)]).toEqual(["Germany|en", "Germany|de", "Germany|de"]);
  });

  it("a location, a language or a depth in the caller's own fields is dropped — the locale is the only way in", () => {
    const req = transport.buildRequest({
      path: "/v3/serp/google/organic/live/advanced",
      mode: "live",
      locale: DE,
      fields: { location_name: "Nowhere", language_code: "zz", depth: 999 },
    });
    const task = JSON.parse(req.body)[0];
    expect(task.location_name).toBe("Germany");
    expect(task.language_code).toBe("de");
    expect(task.depth).toBe(10);
  });

  it("a locale that is not a row of the list is refused before anything is sent", () => {
    const build = (locale: unknown) => () =>
      transport.buildRequest({ path: "/v3/dataforseo_labs/google/keyword_overview/live", mode: "live", locale: locale as never, fields: {} });
    expect(build({ country: "FR", language: "fr" })).toThrow(/not on the list/);
    expect(build({ country: "GB", language: "de" })).toThrow(/not on the list/);
    expect(build(null)).toThrow(/not on the list/);
  });

  it("a read bought in one country is never served to a site in another: the locale is in every cache key", () => {
    expect(transport.localeCacheKey(US)).toBe("United States|en");
    expect(new Set([US, DE, GB, { country: "AT", language: "de" } as const].map(transport.localeCacheKey)).size).toBe(4);
  });

  // On-Page declares neither locale field, and the vendor answers a field
  // an endpoint does not declare with `40501 Invalid Field` and no rows.
  it("the On-Page path carries no location_name, no language_code and no depth, whatever the caller sends", () => {
    const req = transport.buildRequest({
      path: "/v3/on_page/instant_pages",
      mode: "live",
      locale: null,
      fields: { url: "https://example.com/", location_name: "Nowhere", language_code: "zz", depth: 20 },
    });
    const task = JSON.parse(req.body)[0];
    expect(task).not.toHaveProperty("location_name");
    expect(task).not.toHaveProperty("language_code");
    expect(task).not.toHaveProperty("depth");
    expect(task.url).toBe("https://example.com/");
  });

  it("an LLM Mentions path is refused before anything is sent, in a locale that is on the list: it is not bought", () => {
    expect(() =>
      transport.buildRequest({
        path: "/v3/ai_optimization/llm_mentions/search_mentions/live",
        mode: "live",
        locale: US,
        fields: { target: [{ domain: "example.com" }] },
      })
    ).toThrow(/not a path this package buys/);
  });
});

describe("the transport sends only the paths the endpoint modules use (BUILD §6.4's never-list)", () => {
  const US = { country: "US", language: "en" } as const;

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    "/v3/dataforseo_labs/google/historical_rank_overview/live",
    "/v3/dataforseo_labs/google/historical_serps/live",
    "/v3/dataforseo_labs/google/historical_keyword_data/live",
    "/v3/ai_optimization/ai_keyword_data/keywords_search_volume/live",
    "/v3/ai_optimization/ai_keyword_data/available_filters",
    "/v3/serp/bing/organic/live/advanced",
  ])("POST %s is refused before anything is sent, in a locale on the list", async (path) => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    expect(() => transport.buildRequest({ path, mode: "live", locale: US, fields: {} })).toThrow(/not a path this package buys/);
    await expect(transport.sendRequest({ path, mode: "live", locale: US, fields: {} })).rejects.toThrow(/not a path this package buys/);
    expect(stub.requests).toEqual([]);
  });

  it.each([
    "/v3/dataforseo_labs/google/historical_serps/task_get/advanced/task-id-fixture",
    "/v3/serp/bing/organic/task_get/advanced/task-id-fixture",
    "/v3/ai_optimization/ai_keyword_data/available_filters",
    "/v3/serp/google/locations/us/extra",
  ])("GET %s is refused before anything is sent", async (path) => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    await expect(transport.sendGet(path)).rejects.toThrow(/not a path this package reads/);
    expect(stub.requests).toEqual([]);
  });

  /** Every request an export makes, answered as the vendor does: a queued post is created, everything else answers. */
  const answering = () =>
    stubVendorFetch((request) => (request.url.endsWith("/task_post") ? taskCreated() : envelope(request.url.includes("/locations/") ? undefined : { items: [] })));
  const urls = (stub: { requests: { method: string; url: string }[] }) => stub.requests.filter((r) => r.url.startsWith("https://api.dataforseo.com")).map((r) => `${r.method} ${r.url.replace("https://api.dataforseo.com", "")}`);
  const SCOPE = { site: "site-1" } as const;
  const soon = () => Date.now() + 20;

  const CASES: Record<(typeof APPROVED_EXPORTS)[number], { run: () => Promise<unknown>; sent: string[] }[]> = {
    rankedKeywords: [{ run: () => dataforseo.rankedKeywords(fakeCostContext().ctx, { domain: "example.com", rows: constants.PRICE_BOOK.RANKED_FREE_ROWS, locale: US }), sent: ["POST /v3/dataforseo_labs/google/ranked_keywords/live"] }],
    keywordSuggestions: [{ run: () => dataforseo.keywordSuggestions(fakeCostContext().ctx, { seed: "crm", rows: constants.VENDOR.suggestionsRows, volume: { min: 0, max: 1000, maxDifficulty: 50 }, locale: US }), sent: ["POST /v3/dataforseo_labs/google/keyword_suggestions/live"] }],
    keywordOverview: [{ run: () => dataforseo.keywordOverview(fakeCostContext().ctx, { keywords: ["crm"], locale: US }), sent: ["POST /v3/dataforseo_labs/google/keyword_overview/live"] }],
    serpOrganic: [
      { run: () => dataforseo.serpOrganic(fakeCostContext().ctx, { query: "crm", mode: "live", loadAsyncAiOverview: false, locale: US, scope: SCOPE, freshnessDays: 7 }), sent: ["POST /v3/serp/google/organic/live/advanced"] },
      {
        run: () => dataforseo.serpOrganic(fakeCostContext().ctx, { query: "crm", mode: "std", loadAsyncAiOverview: false, locale: US, scope: SCOPE, freshnessDays: 7, pollMs: 0 }),
        sent: ["POST /v3/serp/google/organic/task_post", "GET /v3/serp/google/organic/task_get/advanced/task-id-fixture"],
      },
    ],
    aiMode: [
      { run: () => dataforseo.aiMode(fakeCostContext().ctx, { query: "crm", mode: "live", locale: US, scope: SCOPE }), sent: ["POST /v3/serp/google/ai_mode/live/advanced"] },
      { run: () => dataforseo.aiMode(fakeCostContext().ctx, { query: "crm", mode: "std", locale: US, scope: SCOPE, untilMs: soon() }), sent: ["POST /v3/serp/google/ai_mode/task_post", "GET /v3/serp/google/ai_mode/task_get/advanced/task-id-fixture"] },
    ],
    llmScraper: [
      {
        run: () => dataforseo.llmScraper(fakeCostContext().ctx, { query: "crm", mode: "std", locale: US, scope: SCOPE, untilMs: soon() }),
        sent: ["POST /v3/ai_optimization/chat_gpt/llm_scraper/task_post", "GET /v3/ai_optimization/chat_gpt/llm_scraper/task_get/advanced/task-id-fixture"],
      },
    ],
    serpNews: [{ run: () => dataforseo.serpNews(fakeCostContext().ctx, { query: "crm", locale: US, scope: SCOPE, freshnessDays: 1, searchParam: "&tbs=qdr:w" }), sent: ["POST /v3/serp/google/news/live/advanced"] }],
    renderedPage: [{ run: () => dataforseo.renderedPage(fakeCostContext().ctx, { url: "https://example.com/", freshnessDays: 7 }), sent: ["POST /v3/on_page/instant_pages", "POST /v3/on_page/raw_html"] }],
    placeLocation: [{ run: () => dataforseo.placeLocation({ place: { name: "Austin" }, country: "US" }), sent: ["GET /v3/serp/google/locations/us"] }],
    placeNames: [{ run: () => dataforseo.placeNames("DE"), sent: ["GET /v3/serp/google/locations/de"] }],
  };

  it("a keyword with an operator is refused at 0¢ with nothing sent; a plain one is sent", async () => {
    const { ctx, calls } = fakeCostContext(), read = (query: string) => dataforseo.serpOrganic(ctx, { query, mode: "live", loadAsyncAiOverview: false, locale: US, scope: SCOPE, freshnessDays: 7 });
    const stub = answering();
    expect(await read("crm (site:axios.com OR site:bbc.co.uk)")).toMatchObject({ kind: "unmeasured" });
    expect([urls(stub), calls.length]).toEqual([[], 0]);
    await read("crm");
    expect(urls(stub)).toEqual(["POST /v3/serp/google/organic/live/advanced"]);
  });

  it.each(Object.entries(CASES).flatMap(([name, cases]) => cases.map((c, i) => [`${name} #${i + 1}`, c] as const)))(
    "%s still sends its path",
    async (_name, c) => {
      const stub = answering();
      await c.run();
      expect(urls(stub)).toEqual(c.sent);
    }
  );
});

describe('BP-008 error behaviour — "Credentials come from BP-005\'s env and never appear in a log, a payload or an error message" (WO-023 test-plan row 4)', () => {
  // The raw plaintext strings, **and** the Basic-auth token the transport
  // derives from them — a log that stringifies the finished `Authorization`
  // header leaks the credential just as surely as one that stringifies the
  // raw fields, and a check for only the plaintext strings is vacuous
  // against exactly that mistake (the base64 form contains neither
  // substring verbatim). Caught by mutation probe during implementation:
  // logging `request.headers` on a failure path passed the plaintext-only
  // version of this check and failed once the encoded form was added.
  const BASIC_TOKEN = Buffer.from(`${ENV_FIXTURE.DATAFORSEO_LOGIN}:${ENV_FIXTURE.DATAFORSEO_PASSWORD}`).toString("base64");
  const SECRETS = [ENV_FIXTURE.DATAFORSEO_LOGIN, ENV_FIXTURE.DATAFORSEO_PASSWORD, BASIC_TOKEN, `Basic ${BASIC_TOKEN}`];

  function assertNoSecretIn(value: unknown): void {
    const text = value === undefined ? "undefined" : typeof value === "string" ? value : JSON.stringify(value);
    for (const secret of SECRETS) {
      expect(text).not.toContain(secret);
    }
  }

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("the request's own Authorization header does carry the credential (sanity: the transport is not silently unauthenticated)", () => {
    const req = transport.buildRequest({ locale: { country: "US", language: "en" }, path: "/v3/serp/google/organic/live/advanced", mode: "live" });
    const expected = `Basic ${Buffer.from(`${ENV_FIXTURE.DATAFORSEO_LOGIN}:${ENV_FIXTURE.DATAFORSEO_PASSWORD}`).toString("base64")}`;
    expect(req.headers.Authorization).toBe(expected);
  });

  it("a rejected fetch produces an outcome, a console record, and (if anything is thrown) a thrown value that never contain the credential", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED 203.0.113.9:443")));

    let thrown: unknown;
    let outcome: Awaited<ReturnType<typeof transport.sendRequest>> | undefined;
    try {
      outcome = await transport.sendRequest({ locale: { country: "US", language: "en" }, path: "/v3/serp/google/organic/live/advanced", mode: "live", fields: { keyword: "x" } });
    } catch (error) {
      thrown = error;
    }

    assertNoSecretIn(outcome);
    assertNoSecretIn(thrown instanceof Error ? thrown.message : thrown);

    const logCalls = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.error).mock.calls];
    for (const call of logCalls) assertNoSecretIn(call);

    // And the failure is legible as a failure — never silently swallowed.
    expect(outcome).toEqual({ ok: false, failure: "transport", reason: expect.stringContaining("dataforseo") });
  });

  it("a non-2xx vendor response produces an outcome and console record that never contain the credential", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: async () => ({}),
      })
    );

    const outcome = await transport.sendRequest({ locale: { country: "US", language: "en" }, path: "/v3/serp/google/organic/live/advanced", mode: "live" });
    assertNoSecretIn(outcome);
    expect(outcome.ok).toBe(false);

    const logCalls = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.error).mock.calls];
    for (const call of logCalls) assertNoSecretIn(call);
  });

  it("a successful response's outcome payload carries only the parsed body — no header, no request echo", async () => {
    const body = { tasks: [{ result: [{ keyword: "x" }] }] };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => body,
      })
    );

    const outcome = await transport.sendRequest<typeof body>({ locale: { country: "US", language: "en" }, path: "/v3/serp/google/organic/live/advanced", mode: "live" });
    expect(outcome).toEqual({ ok: true, payload: body });
    assertNoSecretIn(outcome);
  });
});

describe("the account balance is a free read, outside every cap", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the recorded user_data answer with one GET, no cost context and no ledger row, priced 0", async () => {
    const { readFileSync } = await import("node:fs");
    const { readAccount } = await import("../../src/lib/vendors/dataforseo/account.ts");
    const recorded = JSON.parse(readFileSync(new URL("./fixtures/user-data.json", import.meta.url), "utf8")) as unknown;
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(url);
        return { ok: true, status: 200, statusText: "OK", json: async () => recorded };
      })
    );

    await expect(readAccount()).resolves.toEqual({ balanceCents: 2443, depositedCents: 10100 });
    // A ledger write or a cap check would be a second request here.
    expect(urls).toEqual(["https://api.dataforseo.com/v3/appendix/user_data"]);
  });
});
