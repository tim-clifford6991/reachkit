// The sweep that finishes a weekly pass nobody is coming back for: which filters its queries carry and what the answers mean.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";

applyEnvFixture();

vi.mock("@/lib/db", () => ({ dbAdmin: vi.fn() }));

import { dbAdmin } from "@/lib/db";
import { TIMING } from "@/lib/config/constants";
import { finishScanLeftRunning, scansLeftRunning } from "@/lib/scan/stuck";

/** One recorded call: the table, the verb, every filter in the order the
 *  module applied them, and the values a write carried. */
interface Recorded {
  table: string;
  verb: "select" | "update";
  filters: [string, string, string][];
  values: Record<string, unknown> | null;
  order: { column: string; ascending: boolean } | null;
  limit: number | null;
}

const calls: Recorded[] = [];

/** What the next query answers with. A `null` error and a row list is the
 *  ordinary case; a message is the database refusing. */
let answer: { data: unknown[] | null; error: { message: string } | null } = { data: [], error: null };

function fakeClient(): unknown {
  return {
    from(table: string) {
      const call: Recorded = { table, verb: "select", filters: [], values: null, order: null, limit: null };
      calls.push(call);
      const builder = {
        select() {
          return builder;
        },
        update(values: Record<string, unknown>) {
          call.verb = "update";
          call.values = values;
          return builder;
        },
        eq(column: string, value: string) {
          call.filters.push([column, "eq", value]);
          return builder;
        },
        lt(column: string, value: string) {
          call.filters.push([column, "lt", value]);
          return builder;
        },
        order(column: string, opts: { ascending: boolean }) {
          call.order = { column, ascending: opts.ascending };
          return builder;
        },
        limit(n: number) {
          call.limit = n;
          return builder;
        },
        then(resolve: (value: typeof answer) => unknown) {
          return Promise.resolve(answer).then(resolve);
        },
      };
      return builder;
    },
  };
}

const NOW = new Date("2026-09-10T04:18:00.000Z");
const GHOST = "2507cd65-a899-4dd1-9fbb-b7284eca688d";

beforeEach(() => {
  calls.length = 0;
  answer = { data: [], error: null };
  vi.mocked(dbAdmin).mockReturnValue(fakeClient() as ReturnType<typeof dbAdmin>);
});

describe("scansLeftRunning — which weekly passes are not coming back", () => {
  it("asks for weekly rows older than the bound a weekly pass ends within, oldest first and bounded", async () => {
    answer = { data: [{ id: GHOST }], error: null };
    expect(await scansLeftRunning(NOW)).toEqual([GHOST]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.filters).toEqual([["tier", "eq", "weekly"], ["status", "eq", "running"], ["created_at", "lt", new Date(NOW.getTime() - TIMING.weeklyPassEndsWithinS * 1000).toISOString()]]);
    expect(calls[0]!.order).toEqual({ column: "created_at", ascending: true });
    expect(calls[0]!.limit).toBeGreaterThan(0);
  });

  it("a database that cannot answer is a fault, not an empty sweep", async () => {
    answer = { data: null, error: { message: "the database is unreachable" } };
    await expect(scansLeftRunning(NOW)).rejects.toThrow(/unreachable/);
  });
});

describe("finishScanLeftRunning — the week is due again", () => {
  it("finishes it as failed, with a reason and an instant, and touches nothing else", async () => {
    answer = { data: [{ id: GHOST }], error: null };
    expect(await finishScanLeftRunning(GHOST)).toEqual({ finished: true });

    const call = calls[0]!;
    expect(call.verb).toBe("update");
    expect(call.values).toMatchObject({ status: "failed", stopped_reason: "failed" });
    expect(typeof call.values!.finished_at).toBe("string");
    // The money the frozen pass did spend stays where the ledger is
    // (§6.5's `fetches`), and `cost_cents` is the stored report's field.
    expect(call.values).not.toHaveProperty("cost_cents");
    expect(call.values).not.toHaveProperty("report");
  });

  it("never claims a ceiling that would mean a stored report — a ghost stored none", async () => {
    answer = { data: [{ id: GHOST }], error: null };
    await finishScanLeftRunning(GHOST);
    expect(calls[0]!.values!.stopped_reason).not.toBe("time_ceiling");
    expect(calls[0]!.values!.stopped_reason).not.toBe("spend_ceiling");
  });

  it("writes only a row that is still running, so a pass finishing underneath it keeps its report", async () => {
    answer = { data: [], error: null };
    expect(await finishScanLeftRunning(GHOST)).toEqual({ finished: false });
    expect(calls[0]!.filters).toContainEqual(["id", "eq", GHOST]);
    expect(calls[0]!.filters).toContainEqual(["status", "eq", "running"]);
  });

  it("a database that cannot write is a fault the tick sees", async () => {
    answer = { data: null, error: { message: "the database is unreachable" } };
    await expect(finishScanLeftRunning(GHOST)).rejects.toThrow(/unreachable/);
  });
});
