// `scans.score` and the stored verdict cannot disagree, against the whole schema on a live database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, resetSchema, applyMigrations } from "../../db/substrate";

function insertScan(reportKind: "measured" | "unmeasured", score: "null" | number): { ok: boolean; message?: string } {
  const report = JSON.stringify({ verdict: { scoreAndBand: { kind: reportKind } } }).replace(/'/g, "''");
  const scoreLiteral = score === "null" ? "null" : String(score);
  try {
    psql([
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `insert into scans (domain, tier, status, score, report) values ('example.com', 'free', 'done', ${scoreLiteral}, '${report}'::jsonb);`,
    ]);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

describe(
  'REQ-004 c12, storage half — "Every number the report shows and the product stores comes from the scan …" — verdict/constraint · the scalar and the blob cannot disagree',
  () => {
    beforeAll(() => {
      resetSchema();
      applyMigrations();
    });

    afterAll(() => {
      resetSchema();
    });

    it("kind unmeasured with a non-null score is refused", () => {
      const result = insertScan("unmeasured", 50);
      expect(result.ok).toBe(false);
    });

    it("kind measured with a null score is refused", () => {
      const result = insertScan("measured", "null");
      expect(result.ok).toBe(false);
    });

    it("kind unmeasured with a null score is accepted", () => {
      const result = insertScan("unmeasured", "null");
      expect(result.ok).toBe(true);
    });

    it("kind measured with a non-null score is accepted", () => {
      const result = insertScan("measured", 50);
      expect(result.ok).toBe(true);
    });
  }
);
