// The customer's rivals as a paid pass buys them: no duplicate, and a failed read is never an empty list.
import { applyEnvFixture } from "../../mail/env-fixture";

applyEnvFixture();

import { beforeEach, describe, expect, it, vi } from "vitest";

interface Query {
  table: string;
  filters: [string, unknown][];
}

const state: { rows: unknown[]; error: { message: string } | null; queries: Query[] } = {
  rows: [],
  error: null,
  queries: [],
};

vi.mock("@/lib/db", () => ({
  dbAdmin: () => ({
    from(table: string) {
      const query: Query = { table, filters: [] };
      state.queries.push(query);
      const self = {
        select: () => self,
        eq(column: string, value: unknown) {
          query.filters.push([column, value]);
          return self;
        },
        limit: () => self,
        then: (resolve: (r: unknown) => unknown) =>
          Promise.resolve(resolve({ data: state.error ? null : state.rows, error: state.error })),
      };
      return self;
    },
  }),
  db: () => {
    throw new Error("trackedRivals reads through dbAdmin()");
  },
}));

const { trackedRivals } = await import("../../../src/lib/market/rivals/tracked");

const SITE = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  state.rows = [];
  state.error = null;
  state.queries.length = 0;
});

describe("REQ-096 — one entry per rival the customer chose, in their order", () => {
  it("reads the site it was asked about and no other", async () => {
    state.rows = [{ competitors: [] }];
    await trackedRivals(SITE);
    expect(state.queries).toHaveLength(1);
    expect(state.queries[0]!.table).toBe("sites");
    expect(state.queries[0]!.filters).toEqual([["id", SITE]]);
  });
});

describe("what cannot be a target is not sent to a vendor as one", () => {
  it("drops a duplicate rather than buying the same rival twice", async () => {
    state.rows = [{ competitors: ["a.com", "https://www.a.com/pricing", "b.com"] }];
    expect(await trackedRivals(SITE)).toEqual(["a.com", "b.com"]);
  });
});

describe("no rivals, no site and no answer are three different things", () => {
  it("a query that failed throws rather than answering an empty list", async () => {
    state.error = { message: "connection reset" };
    await expect(trackedRivals(SITE)).rejects.toThrow(/trackedRivals/);
  });
});
