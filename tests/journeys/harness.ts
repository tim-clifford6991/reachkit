// tests/journeys/harness.ts — the doubles the journeys share. Not a suite.
//
// A journey keeps its own market, its own pages and its own steps. What it
// stands them on — the copy registry by key, the job platform, the
// customer's server, the model, the mail vendor, the clock — is here, once.
// A `vi.mock` factory reaches it through a dynamic import, which runs after
// this file and the journey's own state exist:
//
//   vi.mock("next/headers", async () => (await import("./harness")).nextHeaders(cookieJar));
//
// The database double stays the one each journey already stands on
// (`../publish/harness` or `../scan/run/harness`): the two answer different
// questions, and this file imports neither.
import type { RobotsPolicy } from "../../src/lib/egress/types";

export const JOURNEY_TIMEOUT_MS = 60_000;

// ── Module doubles, for `vi.mock` ───────────────────────────────────────

/** The copy registry as its keys: mails and notices are asserted by key. */
export async function copyByKey(importOriginal: <T>() => Promise<T>) {
  const actual = await importOriginal<typeof import("@/lib/presentation/copy")>();
  return {
    ...actual,
    copy: (key: string, vars?: Record<string, string | number>) =>
      vars === undefined ? key : `${key}(${Object.values(vars).join(",")})`,
    wordsOf: (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, key])),
  };
}

/** No journey reaches a vendor from the research step: its reads and its
 *  one search are stood in for, and the page is written from the business's
 *  own facts. */
export async function researchStandIn(importOriginal: <T>() => Promise<T>) {
  const fixtures = await import("../generate/fixtures");
  return fixtures.researchStandIn(await importOriginal<object>());
}

/** What a pack must hold is `tests/generate/pipeline/pack.test.ts`'s; a
 *  journey's pack is built from what the run read and is short of nothing. */
export async function packStandIn(importOriginal: <T>() => Promise<T>) {
  const fixtures = await import("../generate/fixtures");
  return fixtures.packStandIn(await importOriginal<object>());
}

/** The job platform: `sendJobEvent` hands each event to the journey. */
export function jobsClient(onSend: (name: string, data: Record<string, unknown>, at: Date | null) => void) {
  return {
    sendJobEvent: async (name: string, data: Record<string, unknown>, options: { at?: Date } = {}) => {
      onSend(name, data, options.at ?? null);
    },
  };
}

/** `next/headers` over a cookie jar the journey holds. */
export function nextHeaders(cookieJar: Map<string, string>) {
  return {
    cookies: async () => ({
      getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
      get: (name: string) => {
        const value = cookieJar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        cookieJar.set(name, value);
      },
      delete: (name: string) => {
        cookieJar.delete(name);
      },
    }),
    headers: async () => new Headers(),
  };
}

/** The hosted adapter clears the edge's cache on delivery and a Server
 *  Function revalidates the app it changed (issue 837); outside a request
 *  there is no cache. */
export function nextCache() {
  return {
    revalidateTag: () => undefined,
    revalidatePath: () => undefined,
    // A served article tags its render; outside Next there is no cache to tag.
    unstable_cache: <A extends unknown[], R>(fn: (...args: A) => R) => fn,
  };
}

/** A `robots.txt` that allows every page. */
export function openRobots(a: { readAt?: () => Date; disallowedAgents?: Record<string, boolean> } = {}) {
  return {
    readRobots: async (origin: string): Promise<RobotsPolicy> => ({
      ok: true,
      origin,
      readAt: a.readAt?.() ?? new Date(),
      disallowsAll: false,
      disallowedAgents: a.disallowedAgents ?? {},
      sitemaps: [],
      absent: false,
    }),
  };
}

// ── Vendor answers ──────────────────────────────────────────────────────

/** DataForSEO's envelope around one result. */
export function envelope(result: unknown): unknown {
  return { tasks: [{ id: "task-fixture", status_code: 20000, status_message: "Ok.", result: [result] }] };
}

/** Anthropic's SDK client for a scan: the brief of the site, the
 *  question phrasing (as the vendor answers under a forced tool, issue
 *  512) and the week's judgement. Every input is recorded in `calls`. */
export function anthropicForScan(a: { profile: Parameters<typeof import("../llm/fixtures").briefAnswer>[0]; calls: string[] }) {
  class FakeAnthropic {
    messages = {
      create: async (request: { system?: string; messages: { content: string }[] }) => {
        const input = (await import("../llm/fixtures")).askedOf(request);
        a.calls.push(input);
        const { briefAnswer, toolUseMessage } = await import("../llm/fixtures");
        if (input.includes('"evidence"')) return toolUseMessage(briefAnswer(a.profile), 900, 900, "brief");
        const { task, topics, searches } = JSON.parse(input) as { task?: string; topics?: { i: number }[]; searches?: string[] };
        // Every search a pass is about to measure is on its market.
        if (task?.startsWith("You judge Google searches")) return toolUseMessage({ searches: searches!.map((search) => ({ search, verdict: "on_market" })) }, 900, 220, "market-searches");
        // The week's judgement keeps every topic it is shown, in the order shown.
        if (topics !== undefined) return toolUseMessage({ order: topics.map(({ i }) => i), pages: [], repeats: [], not_ours: [], missing: [] }, 900, 220, "topic-judge");
        const keywords = (JSON.parse(input) as { keywords: { id: string; keyword: string }[] }).keywords;
        return toolUseMessage(
          { questions: keywords.map((row) => ({ id: row.id, text: `What's the best ${row.keyword}?` })) },
          900,
          220,
          "question-phrasing"
        );
      },
    };
  }
  return { default: FakeAnthropic };
}

export interface SentMail {
  to: string[];
  subject: string;
  html: string;
}

/** Resend's transport, writing every mail into `inbox`. */
export async function captureMail<T = SentMail>(inbox: T[]): Promise<void> {
  const { __setVendorTransportForTesting } = await import("../mail/resend-stub");
  __setVendorTransportForTesting(async (payload: string) => {
    inbox.push(JSON.parse(payload) as T);
    return { status: 200, headers: {}, body: JSON.stringify({ id: `resend-${inbox.length}` }) };
  });
}
