// A 3 MB home page: its text reaches the profile prompt bounded, while the measurement still reads all of it.
//
// The measure module imports the vendor client for its default port, and
// `src/lib/config/env.ts` validates every binding at module load — so a
// valid-shaped fixture is set before the static imports run (the same use
// as `tests/measure/domain/measure-domain.test.ts`). No credential here is
// real; every port is doubled and `@/lib/llm` is stubbed.
vi.hoisted(() => {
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
  for (const [key, value] of Object.entries(ENV_FIXTURE)) process.env[key] = value;
});

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWN_DOCUMENT_MAX_BYTES, PROFILE_INPUT_MAX_CHARS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { FetchOutcome } from "@/lib/egress/types";
import { deriveProfile, PROFILE_FIELDS, PROFILE_TASK } from "@/lib/market/questions/profile";
import { measureDomain, type MeasurePorts } from "@/lib/measure";
import { parseOnPage, visibleText } from "@/lib/measure/parse";
import { measured } from "@/lib/measure/measured";
import type { RankedResult } from "@/lib/vendors/dataforseo/types";

/** The profile prompt at its largest: the fixed instruction with both page
 *  keys present, plus the pin — which bounds the pages' serialised length,
 *  so this is exact, not an estimate. */
const PROFILE_PROMPT_MAX_CHARS =
  JSON.stringify({ task: PROFILE_TASK, fields: PROFILE_FIELDS, home: "", pricing: "" }).length +
  PROFILE_INPUT_MAX_CHARS;

const DOMAIN = "big.example";
const HOME = `https://${DOMAIN}/`;
const PRICING = `https://${DOMAIN}/pricing`;
const READ_AT = new Date("2026-09-11T09:00:00.000Z");

const FILLER = `<p>${"Teams plan their work together in one shared place. ".repeat(20)}</p>\n`;
const TAIL = "<h2>How much does it cost at the very end?</h2><p>The answer sits at the bottom of the page.</p>";
const BIG_HOME = `<html><body><a href="/pricing">Pricing</a>\n${FILLER.repeat(
  Math.ceil(3_000_000 / FILLER.length)
)}${TAIL}</body></html>`;
const PRICING_HTML = `<html><body><h2>What does it cost?</h2><p>${"Twelve pounds a month. ".repeat(50)}</p></body></html>`;

function ok(url: string, html: string): FetchOutcome {
  return { ok: true, status: 200, url, html, bytes: html.length, readAt: READ_AT, headers: {} };
}

function fakeCost(): CostContext {
  const context = {
    async recordFetch<P>(call: { costCents: number; run: () => Promise<P> }) {
      return { payload: await call.run(), fresh: true, costCents: call.costCents };
    },
    capHit: () => false,
    spentCents: () => 0,
    degraded: () => false,
  };
  return context as unknown as CostContext;
}

const PORTS: MeasurePorts = {
  async fetchDocument(url: string) {
    if (url === HOME) return ok(HOME, BIG_HOME);
    if (url === PRICING) return ok(PRICING, PRICING_HTML);
    return { ok: false, reason: "status", url, readAt: READ_AT };
  },
  async readRobots(origin: string) {
    return {
      ok: true,
      origin,
      readAt: READ_AT,
      disallowsAll: false,
      disallowedAgents: {},
      sitemaps: [],
      absent: true,
    };
  },
  async rankedKeywords() {
    return measured<RankedResult>({ rows: [], total: null }, READ_AT);
  },
};

const serialised = (text: string | undefined) => (text === undefined ? 0 : JSON.stringify(text).length - 2);

let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  llmMock.mockReset();
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  logSpy.mockRestore();
});

describe("a 3 MB home page: the prompt is bounded, the measurement is not (issue #523)", () => {
  it("the fixture is the case: at least 3 MB, inside the own-document cap, its text many times the pin", () => {
    expect(BIG_HOME.length).toBeGreaterThanOrEqual(3_000_000);
    expect(BIG_HOME.length).toBeLessThanOrEqual(OWN_DOCUMENT_MAX_BYTES);
    expect(visibleText(BIG_HOME).length).toBeGreaterThan(PROFILE_INPUT_MAX_CHARS * 100);
  });

  it("the measurement reads the whole document — its facts are the whole document's, the heading at the very end included", async () => {
    const m = await measureDomain(fakeCost(), { domain: DOMAIN, at: READ_AT, tier: "weekly" }, PORTS);
    expect(m.onPage.kind).toBe("measured");
    if (m.onPage.kind !== "measured") return;
    expect(m.onPage.value).toEqual(parseOnPage({ url: HOME, html: BIG_HOME }));
    expect(m.onPage.value.visibleChars).toBe(visibleText(BIG_HOME).length);
    expect(m.onPage.value.headings).toBe(1);
    expect(m.text.home).toBe(visibleText(BIG_HOME));
  });

  it("the profile prompt built from it carries home plus pricing text of at most the pin, home first, cut at a word", async () => {
    const m = await measureDomain(fakeCost(), { domain: DOMAIN, at: READ_AT, tier: "weekly" }, PORTS);
    const home = m.text.home!;
    llmMock.mockResolvedValueOnce({ kind: "unmeasured", reason: "undeterminable", at: READ_AT });

    await deriveProfile(fakeCost(), { home, ...(m.text.pricing === null ? {} : { pricing: m.text.pricing }) });

    expect(llmMock).toHaveBeenCalledTimes(1);
    const input = llmMock.mock.calls[0]![1].input as { task: string; fields: unknown; home: string; pricing?: string };
    expect(serialised(input.home) + serialised(input.pricing)).toBeLessThanOrEqual(PROFILE_INPUT_MAX_CHARS);
    expect(JSON.stringify(input).length).toBeLessThanOrEqual(PROFILE_PROMPT_MAX_CHARS);
    // Home first: it took nearly all of the bound, and it is the page's own
    // opening text, ending where a word ends.
    expect(input.home.length).toBeGreaterThan(PROFILE_INPUT_MAX_CHARS - 100);
    expect(home.startsWith(input.home)).toBe(true);
    expect(/\s/.test(home.charAt(input.home.length))).toBe(true);
    // The pricing page gets only what the home page left — at most a word
    // or two here, and only ever its own opening words.
    if (input.pricing !== undefined) expect(m.text.pricing!.startsWith(input.pricing)).toBe(true);
    // The measurement's copy is untouched by the bound.
    expect(m.text.home!.length).toBe(visibleText(BIG_HOME).length);
  });
});
