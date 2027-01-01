// tests/scan/report/rescore-store.ts — the stored scans the
// scoring suites share. Not a suite of its own: vitest collects `*.test.ts`.
import { readFileSync } from "node:fs";
import { pageFactsOf } from "../../../src/lib/scan/page-facts";
import type { StoredScanRow } from "../../../src/lib/scan/rescore-port";
import type { StoredRead } from "../../../src/lib/scan/home-reads";

export const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

export interface FixtureScan {
  id: string;
  createdAt: string;
  status: StoredScanRow["status"];
  score: number | null;
  drivers: unknown;
  report: Record<string, unknown>;
  home: { created_at: string; payload: unknown } | null;
  rendered: readonly { created_at: string; payload: unknown }[];
}

/** A scan as #1429's fixtures stored it. */
export const fixture = (domain: string): FixtureScan =>
  (read(`./fixtures/rescore/${domain}.json`) as { scans: FixtureScan[] }).scans[0]!;

/** A stored read, or a fixture scan's stored home reads, as the re-score reads them: their facts. */
export const readOf = (domain: string, source: StoredRead["source"], read: { created_at: string; payload: unknown }): StoredRead => ({ source, created_at: read.created_at, facts: pageFactsOf(`https://${domain}/`, read.payload) });
