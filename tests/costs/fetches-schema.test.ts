// `fetches`: its columns, indexes, units and the absence of a unique key, against the whole schema on a live database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, psqlRows, resetSchema, applyMigrations } from "../db/substrate";

/** Runs `sql` and returns whether it raised (never throws itself). */
function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

beforeAll(() => {
  resetSchema();
  applyMigrations();
});

afterAll(() => {
  resetSchema();
});

function freshScanId(): string {
  const rows = psqlRows(
    `insert into scans (domain, tier, status) values ('fetches-schema-${Math.random().toString(36).slice(2)}.example.com', 'free', 'running') returning id;`
  );
  const [row] = rows;
  const [id] = row ?? [];
  if (!id) throw new Error("insert into scans returned no id");
  return id;
}

function insertFetch(opts: {
  scanId: string;
  source?: string;
  cacheKey?: string;
  policyVersion?: number;
  costCents?: number;
  reservedCents?: number;
  payload?: string; // raw jsonb literal, e.g. "'[]'::jsonb"
}): string {
  const {
    scanId,
    source = "serpOrganic",
    cacheKey = "k1",
    policyVersion = 1,
    costCents = 20,
    reservedCents = 20,
    payload = "'[1]'::jsonb",
  } = opts;
  const rows = psqlRows(
    `insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload)
     values ('${scanId}', '${source}', '${cacheKey}', ${policyVersion}, ${costCents}, ${reservedCents}, ${payload})
     returning id;`
  );
  const [row] = rows;
  const [id] = row ?? [];
  if (!id) throw new Error("insert into fetches returned no id");
  return id;
}

describe(
  'BP-007 `## Data model delta`: "`fetches` — `id, scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload jsonb, created_at`" ... "Indexed `(source, cache_key, policy_version, created_at desc)` for the cache read and on `scan_id` for the ledger read."',
  () => {

    it("`billed_cents` is nullable, so every older row and every call with no charge on its response stays valid (issue 1408)", () => {
      const rows = psqlRows(
        `select data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'fetches' and column_name = 'billed_cents';`
      );
      expect(rows).toEqual([["numeric", "YES"]]);
    });

    it("`reserved_cents` is present and not null — a missing column fails this test", () => {
      const rows = psqlRows(
        `select data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'fetches' and column_name = 'reserved_cents';`
      );
      expect(rows).toEqual([["numeric", "NO"]]);
    });

    it("`payload` is jsonb", () => {
      const rows = psqlRows(
        `select data_type from information_schema.columns where table_schema = 'public' and table_name = 'fetches' and column_name = 'payload';`
      );
      expect(rows).toEqual([["jsonb"]]);
    });

    it("the composite cache-read index `(source, cache_key, policy_version, created_at desc)` exists", () => {
      const rows = psqlRows(
        `select indexdef from pg_indexes where schemaname = 'public' and tablename = 'fetches' and indexname = 'idx_fetches_cache_read';`
      );
      expect(rows).toHaveLength(1);
      const [indexdef] = rows[0] ?? [];
      expect(indexdef).toMatch(/\(source, cache_key, policy_version, created_at DESC\)/);
    });

    it("the `scan_id` ledger-read index exists", () => {
      const rows = psqlRows(
        `select indexdef from pg_indexes where schemaname = 'public' and tablename = 'fetches' and indexname = 'idx_fetches_scan_id';`
      );
      expect(rows).toHaveLength(1);
      const [indexdef] = rows[0] ?? [];
      expect(indexdef).toMatch(/\(scan_id\)/);
    });
  }
);

describe(
  'BP-007 `## Data model delta`: "**Insert-only; no unique constraint on `(source, cache_key, policy_version)`**" (decision 3)',
  () => {
    it("two rows on one `(source, cache_key, policy_version)` triple both insert and persist, distinguishable by `created_at desc`", () => {
      const scanId = freshScanId();
      const firstId = insertFetch({ scanId, source: "rebuy", cacheKey: "same-key", policyVersion: 1, payload: "'[]'::jsonb" });
      // A distinct `created_at` so `created_at desc` genuinely orders them,
      // not merely two rows with the same microsecond timestamp.
      psql(["-v", "ON_ERROR_STOP=1", "-c", `update fetches set created_at = created_at - interval '1 minute' where id = '${firstId}';`]);
      const secondId = insertFetch({ scanId, source: "rebuy", cacheKey: "same-key", policyVersion: 1, payload: "'[2]'::jsonb" });

      const rows = psqlRows(
        `select id from fetches where source = 'rebuy' and cache_key = 'same-key' and policy_version = 1 order by created_at desc;`
      );
      expect(rows.map((r) => r[0])).toEqual([secondId, firstId]);
    });

    it("watch it fail first, re-observed as a permanent regression guard: adding back the dropped unique constraint rejects the second insert on the same triple", () => {
      // Isolate from the previous test's deliberate duplicate (`rebuy`/
      // `same-key`/1) — a table-wide unique constraint fails to even
      // *create* over an existing duplicate anywhere in the table, which
      // is itself confirming evidence (decision 3's constraint cannot
      // coexist with the re-buy this seam requires) but not the specific
      // "second insert rejected" case this test isolates.
      psql(["-v", "ON_ERROR_STOP=1", "-c", "delete from fetches;"]);
      const scanId = freshScanId();
      insertFetch({ scanId, source: "constraint-fixture", cacheKey: "k", policyVersion: 9 });
      expect(
        raises(
          `alter table fetches add constraint fetches_wo276_fixture_unique unique (source, cache_key, policy_version);`
        )
      ).toBe(false); // no duplicate yet — the constraint itself is addable
      expect(
        raises(
          `insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload)
           values ('${scanId}', 'constraint-fixture', 'k', 9, 5, 5, '[]'::jsonb);`
        )
      ).toBe(true); // decision 3's re-buy would be rejected by the constraint this migration deliberately omits
      psql(["-v", "ON_ERROR_STOP=1", "-c", "alter table fetches drop constraint fetches_wo276_fixture_unique;"]);
    });
  }
);

describe(
  'BP-007 `## Data model delta`: "A column, not a second table: the two figures belong to the same call." · "No second table: the ledger, the cache and the raw store are one row"',
  () => {
    it("no other table in `public` carries `cache_key` or `reserved_cents` — no second ledger, no second cache", () => {
      const cacheKeyRows = psqlRows(
        `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'cache_key';`
      );
      expect(cacheKeyRows.map((r) => r[0])).toEqual(["fetches"]);

      const reservedCentsRows = psqlRows(
        `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'reserved_cents';`
      );
      expect(reservedCentsRows.map((r) => r[0])).toEqual(["fetches"]);
    });

    it("`scans.cost_cents` is excluded by name — BP-007's NFR budget roll-up, not a second ledger (and `drafts.cost_cents` is BP-014's own pre-existing roll-up column, unaffected by this migration)", () => {
      const rows = psqlRows(
        `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'cost_cents' order by table_name;`
      );
      expect(rows.map((r) => r[0]).sort()).toEqual(["drafts", "fetches", "scans"]);
    });
  }
);

describe(
  "issue #449 — one unit for money in the ledger: cents to four decimal places",
  () => {
    it("`cost_cents` and `reserved_cents` are `numeric(12,4)`, the unit `CAPS` and the price book are written in", () => {
      const rows = psqlRows(
        `select column_name, data_type, numeric_precision, numeric_scale from information_schema.columns ` +
          `where table_schema = 'public' and table_name = 'fetches' ` +
          `and column_name in ('cost_cents', 'reserved_cents') order by column_name;`
      );
      expect(rows).toEqual([
        ["cost_cents", "numeric", "12", "4"],
        ["reserved_cents", "numeric", "12", "4"],
      ]);
    });
  }
);
