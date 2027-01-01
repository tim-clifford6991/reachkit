// A queued task's wait ends at the caller's ceiling, and no task is posted after it or paid for twice.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { envelope, fakeCostContext, setEnvFixture, stubVendorFetch, taskCreated, taskInQueue } from "./harness.ts";

let ai: typeof import("../../src/lib/vendors/dataforseo/ai.ts");
let constants: typeof import("../../src/lib/config/constants.ts");

beforeAll(async () => {
  setEnvFixture();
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

const SCOPE = { site: "site-902" } as const;

/** The pass's ceiling, as the deadline a caller hands in. */
function ceilingMs(): number {
  return constants.TIMING.paidPassCeilingS * 1000;
}

describe("a caller's own ceiling bounds the standard queue's wait (issue 902)", () => {
  it("gives up when the caller's ceiling runs out, long before the vendor's forty-five minutes", async () => {
    stubVendorFetch((_request, index) => (index === 0 ? taskCreated() : taskInQueue()));
    const { ctx } = fakeCostContext();
    vi.useFakeTimers();

    const pending = ai.llmScraper(ctx, { locale: { country: "US", language: "en" },
      query: "best onboarding software",
      mode: "std",
      scope: SCOPE,
      untilMs: Date.now() + ceilingMs(),
    });
    // One second past the pass's ceiling — and nowhere near the vendor's
    // pinned deadline, which is what used to be the only way out of here.
    await vi.advanceTimersByTimeAsync(ceilingMs() + 1000);
    const result = await pending;

    expect(result.kind).toBe("unmeasured");
    if (result.kind !== "unmeasured") throw new Error("unreachable");
    expect(result.reason).toBe("undeterminable");
    // The whole point: it answered inside the pass's ceiling rather than
    // holding it for the vendor's own deadline.
    expect(ceilingMs()).toBeLessThan(constants.VENDOR.stdQueueDeadlineMin * 60 * 1000);
  });

  it("posts nothing at all once the caller's ceiling has already run out — an unbilled refusal, not a charged task nobody collects", async () => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, ledgered } = fakeCostContext();

    const result = await ai.llmScraper(ctx, { locale: { country: "US", language: "en" },
      query: "best onboarding software",
      mode: "std",
      scope: SCOPE,
      untilMs: Date.now() - 1,
    });

    expect(result.kind).toBe("unmeasured");
    expect(stub.requests).toHaveLength(0);
    // The vendor charges at the post. Nothing was posted, so nothing is
    // settled against the pass's cap.
    expect(ledgered).toEqual([0]);
  });
});

describe("a queued ChatGPT ask read again keeps what the first call keeps", () => {
  it("a retried ask reads the task still on the queue and posts nothing", async () => {
    const stub = stubVendorFetch(() => envelope({ items: [{ markdown: "Try these.", sources: [{ url: "https://cited-one.test/" }] }] }));
    const { ctx, ledgered } = fakeCostContext();
    const keep = vi.fn(async () => {});
    const queued = { held: async () => ({ id: "row-1", taskId: "queued-902", storedAt: new Date() }), keep };
    vi.useFakeTimers();

    const pending = ai.llmScraper({ ...ctx, queued }, { locale: { country: "US", language: "en" }, query: "best crm", mode: "std", scope: SCOPE, untilMs: Date.now() + ceilingMs() });
    await vi.advanceTimersByTimeAsync(constants.VENDOR.stdQueuePollIntervalS * 1000 * 2);

    expect((await pending).kind).toBe("measured");
    expect(stub.requests.every((request) => request.method === "GET")).toBe(true);
    expect(ledgered).toEqual([]);
    expect(keep).toHaveBeenCalledOnce();
  });
});

it("a page's question and a tracked question left in the queue are each collected, once and only while unanswered", async () => {
  const { lateAsksOf } = await import("../../src/lib/scan/weekly/collect.ts");
  const sources = ai.AI_ANSWER_SOURCES;
  const unmeasured = { kind: "unmeasured", reason: "undeterminable", because: "deadline" };
  const page = (text: string, chatgpt: object) => ({ question: { wording: { text } }, engines: [{ engine: "ai_mode", cell: { kind: "no_answer" } }, { engine: "chatgpt", cell: chatgpt }] });
  const report = {
    locale: { country: "US", language: "en", place: { name: "Austin" } },
    prompts: { asked: [{ id: "p1", kind: "category", text: "emergency plumber", question: "Who fixes a burst pipe?" }], answers: [] },
    pageQuestions: { rows: [page("What does a plumber cost?", unmeasured), page("Is a permit needed?", { kind: "no_answer" })] },
  } as unknown as Parameters<typeof lateAsksOf>[0];
  const row = (id: string, engine: "chatgpt" | "ai_mode", key: string) => ({ id, source: sources[engine], cache_key: key, payload: { taskId: `t-${id}` } });

  const asks = lateAsksOf(
    report,
    [
      row("page", "chatgpt", "What does a plumber cost in Austin?|United States|en|site:s"),
      row("answered", "ai_mode", "What does a plumber cost in Austin?|United States|en|site:s"),
      row("other", "chatgpt", "Is a permit needed in Austin?|United States|en|site:s"),
      row("tracked", "chatgpt", "Who fixes a burst pipe?|United States|en|site:s|asof:2026-12-21"),
    ],
    sources
  );

  expect(asks).toEqual([
    { rowId: "page", taskId: "t-page", engine: "chatgpt", question: "What does a plumber cost in Austin?" },
    { rowId: "tracked", taskId: "t-tracked", engine: "chatgpt", promptId: "p1", run: 1 },
  ]);
});
