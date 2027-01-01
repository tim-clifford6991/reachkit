// What the DataForSEO transport refuses before it spends, and the credential never leaves it.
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

let dataforseo: typeof import("../../src/lib/vendors/dataforseo/index.ts");
let transport: typeof import("../../src/lib/vendors/dataforseo/transport.ts");

beforeAll(async () => {
  for (const [key, value] of Object.entries(ENV_FIXTURE)) process.env[key] = value;
  dataforseo = await import("../../src/lib/vendors/dataforseo/index.ts");
  transport = await import("../../src/lib/vendors/dataforseo/transport.ts");
});

describe("every call is made in the site's own country and language, from a closed list, at depth 10 (SPEC §6, D66)", () => {
  const US = { country: "US", language: "en" } as const;
  const DE = { country: "DE", language: "de" } as const;
  const GB = { country: "GB", language: "en" } as const;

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

  it("a read bought in one country is never served to a site in another: the locale is in every cache key", () => {
    expect(transport.localeCacheKey(US)).toBe("United States|en");
    expect(new Set([US, DE, GB, { country: "AT", language: "de" } as const].map(transport.localeCacheKey)).size).toBe(4);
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

  it("a keyword with an operator is refused at 0¢ with nothing sent; a plain one is sent", async () => {
    const { ctx, calls } = fakeCostContext(), read = (query: string) => dataforseo.serpOrganic(ctx, { query, mode: "live", loadAsyncAiOverview: false, locale: US, scope: SCOPE, freshnessDays: 7 });
    const stub = answering();
    expect(await read("crm (site:axios.com OR site:bbc.co.uk)")).toMatchObject({ kind: "unmeasured" });
    expect([urls(stub), calls.length]).toEqual([[], 0]);
    await read("crm");
    expect(urls(stub)).toEqual(["POST /v3/serp/google/organic/live/advanced"]);
  });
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
