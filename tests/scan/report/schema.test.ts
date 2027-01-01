// The current-report pointer, its columns and `store_current_report`, against the whole schema on a live database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, psqlRows, resetSchema, applyMigrations } from "../../db/substrate";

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

function insertScan(opts: { domain: string; isCurrent?: boolean; status?: string }): string {
  const { domain, isCurrent, status = "done" } = opts;
  const columns = ["domain", "tier", "status"];
  const values = [`'${domain}'`, "'free'", `'${status}'`];
  if (isCurrent !== undefined) {
    columns.push("is_current");
    values.push(String(isCurrent));
  }
  const rows = psqlRows(
    `insert into scans (${columns.join(", ")}) values (${values.join(", ")}) returning id;`
  );
  const [row] = rows;
  const [id] = row ?? [];
  if (!id) throw new Error("insert into scans returned no id");
  return id;
}

describe(
  'BP-012 decision 1 — "unique (domain) where is_current plus a single transaction that inserts the new scan and flips the pointer" — the index half',
  () => {
    it("two current reports for one domain are unrepresentable", () => {
      insertScan({ domain: "one-current.example.com", isCurrent: true });
      expect(
        raises(
          `insert into scans (domain, tier, status, is_current) values ('one-current.example.com', 'free', 'done', true);`
        )
      ).toBe(true);
    });
  }
);

describe(
  'BP-012 decision 1 — "a single transaction that inserts the new scan and flips the pointer" — the transaction half (issue #25)',
  () => {
    /** `store_current_report`, called the way `storeCurrentReport` calls it. */
    function store(opts: {
      scanId: string;
      domain: string;
      status?: string;
      score?: number | null;
      stoppedReason?: string;
      makeCurrent: boolean;
      costCents?: number;
    }): void {
      const {
        scanId,
        domain,
        status = "done",
        score = 31,
        stoppedReason = "complete",
        makeCurrent,
        costCents = 6,
      } = opts;
      psql([
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        `select store_current_report('${scanId}'::uuid, '${domain}', null, 'free', '${status}', ` +
          `${score === null ? "null" : score}, '{}'::jsonb, ` +
          `'{"verdict":{"scoreAndBand":{"kind":"${score === null ? "unmeasured" : "measured"}"}}}'::jsonb, ` +
          `${costCents}, '${stoppedReason}', 'none', null, ${makeCurrent});`,
      ]);
    }

    function currentIdsFor(domain: string): string[] {
      return psqlRows(`select id from scans where domain = '${domain}' and is_current;`).map((row) => row[0] ?? "");
    }
    const SECOND = "aaaaaaaa-0000-4000-8000-000000000002";
    const THIRD = "aaaaaaaa-0000-4000-8000-000000000003";

    it("stores a sub-cent roll-up whole — the free pass that cost 0.72¢ (issue #449)", () => {
      // `p_cost_cents` was `integer` and `storeCurrentReport` rounded the
      // seam's figure **up** to feed it, so a pass that spent 0.72¢ stored
      // 1¢ and one that spent 6.3¢ stored 7¢ — the roll-up disagreeing
      // with the `fetches` rows it summarises. Both go through whole now.
      const cheap = "cccccccc-0000-4000-8000-000000000001";
      store({ scanId: cheap, domain: "money-subcent.example.com", makeCurrent: true, costCents: 0.72 });
      expect(psqlRows(`select cost_cents from scans where id = '${cheap}';`)).toEqual([["0.7200"]]);

      const settled = "cccccccc-0000-4000-8000-000000000002";
      store({ scanId: settled, domain: "money-settled.example.com", makeCurrent: true, costCents: 1.12928 });
      expect(psqlRows(`select cost_cents from scans where id = '${settled}';`)).toEqual([["1.1293"]]);
    });

    it("adopts the row the free path already claimed rather than inserting a second", () => {
      const claimed = insertScan({ domain: "flip-adopt.example.com", status: "running" });
      store({ scanId: claimed, domain: "flip-adopt.example.com", makeCurrent: true });
      const rows = psqlRows(`select count(*) from scans where domain = 'flip-adopt.example.com';`);
      expect(rows[0]?.[0]).toBe("1");
      expect(currentIdsFor("flip-adopt.example.com")).toEqual([claimed]);
    });

    it("clears the previous pointer and sets the new one — the domain is never left with none, and never with two", () => {
      store({ scanId: SECOND, domain: "flip-move.example.com", makeCurrent: true });
      expect(currentIdsFor("flip-move.example.com")).toEqual([SECOND]);
      store({ scanId: THIRD, domain: "flip-move.example.com", makeCurrent: true });
      // Exactly one, and it is the new one. Two would have violated the
      // partial unique index; zero would mean the clear committed alone.
      expect(currentIdsFor("flip-move.example.com")).toEqual([THIRD]);
      const kept = psqlRows(`select count(*) from scans where domain = 'flip-move.example.com';`);
      expect(kept[0]?.[0]).toBe("2");
    });

    it("a pass that produced no report leaves the previous report and its date exactly where they were", () => {
      const good = "bbbbbbbb-0000-4000-8000-000000000001";
      const bad = "bbbbbbbb-0000-4000-8000-000000000002";
      store({ scanId: good, domain: "flip-failed.example.com", makeCurrent: true });
      const before = psqlRows(`select created_at from scans where id = '${good}';`);

      store({
        scanId: bad,
        domain: "flip-failed.example.com",
        status: "failed",
        score: null,
        stoppedReason: "failed",
        makeCurrent: false,
      });

      expect(currentIdsFor("flip-failed.example.com")).toEqual([good]);
      expect(psqlRows(`select created_at from scans where id = '${good}';`)).toEqual(before);
      // The failed pass is still recorded — the row exists, it is just not
      // the one the address serves.
      expect(psqlRows(`select status from scans where id = '${bad}';`)).toEqual([["failed"]]);
    });
  }
);
