// tests/jobs/ops-mail-once-1573.test.ts — a job that fails on every tick
// tells the owner once a day per error kind, through the real runner, the
// real incident mail and the real Resend request. The transport answers as
// Resend does: a key it has seen returns the first mail's id and sends none.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";

applyEnvFixture();
const flow = vi.hoisted(() => ({ open: false }));
vi.mock("@/lib/config/constants", async (original) => {
  const real = await original<typeof import("@/lib/config/constants")>();
  return { ...real, FREE_PAGE: { ...real.FREE_PAGE, get open() { return flow.open; } } };
});

const { runJob } = await import("@/jobs/run");
const { sendOwnerDigest } = await import("@/lib/mail/ops/incident");
const { __setVendorTransportForTesting } = await import("../mail/resend-stub");
type JobDefinition = import("@/jobs/types").JobDefinition;

let delivered: string[] = [];

function failing(errorClass: new () => Error): JobDefinition {
  return {
    id: "draft/generate",
    trigger: { kind: "cron", cron: "0 * * * *" },
    idempotencyKey: [],
    run: async () => {
      throw new errorClass();
    },
  };
}

class TimeoutError extends Error {
  override name = "TimeoutError";
}

async function tick(definition: JobDefinition, at: string): Promise<void> {
  vi.setSystemTime(new Date(at));
  await expect(runJob(definition, { data: {}, now: new Date(at), attempt: 0 })).rejects.toThrow();
}

beforeEach(() => {
  delivered = [];
  const seen = new Map<string, string>();
  __setVendorTransportForTesting(async (payload, key?: string) => {
    // A request with no key is always a mail.
    if (key === undefined || !seen.has(key)) {
      if (key === undefined) key = `none-${delivered.length}`;
      seen.set(key, `vendor-${seen.size + 1}`);
      delivered.push(payload);
    }
    return { status: 200, headers: {}, body: JSON.stringify({ id: seen.get(key) }) };
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  __setVendorTransportForTesting(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("one ops mail per job per error kind per day", () => {
  it("a job failing on 4 consecutive ticks sends 1 ops mail", async () => {
    for (const hour of ["06", "07", "08", "09"]) await tick(failing(TypeError), `2026-10-19T${hour}:00:00Z`);
    expect(delivered).toHaveLength(1);
  });

  it("another error kind is its own mail, and so is the next day", async () => {
    await tick(failing(TypeError), "2026-10-19T06:00:00Z");
    await tick(failing(TimeoutError), "2026-10-19T07:00:00Z");
    await tick(failing(TypeError), "2026-10-19T08:00:00Z");
    await tick(failing(TypeError), "2026-10-20T06:00:00Z");
    expect(delivered).toHaveLength(3);
  });
});

it("two maintenance ticks on one day send one owner digest", async () => {
  const claimed = new Set<string>();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (url.pathname.endsWith("/job_error_mails")) {
      const { job_id, day } = JSON.parse(String(init?.body)) as { job_id: string; day: string };
      const fresh = !claimed.has(`${job_id}|${day}`);
      claimed.add(`${job_id}|${day}`);
      return json(fresh ? [{ job_id }] : []);
    }
    if (init?.method === "POST") return new Response(null, { status: 201 });
    return json(url.searchParams.get("kind") === "eq.owner-digest" ? [{ id: 1, read: "job-stale", code: "lead/nurture" }] : []);
  });
  for (const at of ["2026-11-25T07:00:00Z", "2026-11-25T07:05:00Z"]) await expect(sendOwnerDigest("2026-11-25", new Date(at), async () => null)).resolves.toBe(true);
  vi.unstubAllGlobals();
  expect(delivered).toHaveLength(1);
});

it("the owner owes a founder's video a day after payment until the free page opens, then a day after setup, and none before it", async () => {
  const [{ founderDues }, { setBillingStore }, billing] = await Promise.all([import("@/lib/account/offer/due"), import("../stores"), import("../account/billing/memory-store")]);
  const rows: Record<string, object[]> = {
    offer_spots: ["set-up", "not-yet"].map((user_id, i) => ({ place: i + 1, user_id, taken_at: "2026-12-28T12:00:00Z" })),
    sites: [{ user_id: "set-up", domain: "bakery.example", setup_completed_at: "2026-12-29T15:00:00Z" }, { user_id: "not-yet", domain: "saas.example", setup_completed_at: null }],
  };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => new Response(JSON.stringify(rows[new URL(String(input instanceof Request ? input.url : input)).pathname.split("/").at(-1)!] ?? []), { status: 200, headers: { "content-type": "application/json" } }));
  setBillingStore({ ...billing.payingStore(), account: async (id) => ({ ok: true, account: billing.account({ id }) }) });
  /** Who is due in the digest of `day`, and by when. */
  const due = async (day: number) => (await founderDues(new Date(Date.UTC(2026, 11, day - 1, 7)), new Date(Date.UTC(2026, 11, day, 7)))).map((each) => [each.domain, each.by.toISOString()]);
  try {
    expect([await due(29), await due(30)]).toEqual([[["bakery.example", "2026-12-29T12:00:00.000Z"], ["saas.example", "2026-12-29T12:00:00.000Z"]], []]);
    flow.open = true;
    expect([await due(29), await due(30)]).toEqual([[], [["bakery.example", "2026-12-30T15:00:00.000Z"]]]);
  } finally {
    flow.open = false;
    setBillingStore(null);
    vi.unstubAllGlobals();
  }
});
