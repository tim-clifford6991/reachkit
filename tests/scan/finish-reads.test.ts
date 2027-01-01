// A weekly pass's searches whose queued task outlived its ceiling: read once, merged into the stored report and scored again
// through the re-score's guarded write. The vendor and the database are doubles.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { CostContext } from "../../src/lib/costs";
import { measured, unmeasured, type Measured } from "../../src/lib/measure/measured";
import { finishReads, unreadSearches, type FinishStore, type FinishVendor } from "../../src/lib/scan/finish-reads";
import { readStoredReport, type StoredReport } from "../../src/lib/scan/report";
import type { ScanWrite, StoredScanRow } from "../../src/lib/scan/rescore-port";
import type { SerpResult } from "../../src/lib/vendors/dataforseo/types";

const ZAPIER = (
  JSON.parse(readFileSync(new URL("./report/fixtures/rescore/zapier.com.json", import.meta.url), "utf8")) as {
    scans: { id: string; createdAt: string; status: StoredScanRow["status"]; score: number | null; drivers: unknown; report: Record<string, unknown> }[];
  }
).scans[0]!;

const KEYWORDS = [
  "workflow automation platform",
  "ai workflow automation platform",
  "no code workflow automation platform",
  "best workflow automation platform",
  "workflow automation software",
  "workflow automation tools",
  "business process automation",
  "automate repetitive tasks",
  "app integration platform",
  "connect apps without code",
  "zapier alternatives",
  "automation for small business",
];

const PASS_AT = "2026-10-06T03:44:10.827Z";
const NOW = new Date("2026-10-06T03:45:20.000Z");

/** zapier.com's stored report, as a weekly pass whose twelve tasks were all still out would have stored it: no cards. */
function zeroOfTwelve(): Record<string, unknown> {
  const report = structuredClone(ZAPIER.report);
  report.questions = {
    kind: "measured",
    at: PASS_AT,
    value: KEYWORDS.map((keyword, i) => ({ id: `q${i + 1}`, text: "", search: { keyword, volume: 1000 - i }, phrasing: "model" })),
  };
  report.tier = "weekly";
  report.serps = KEYWORDS.map(() => unmeasured("undeterminable", new Date(PASS_AT), "deadline"));
  report.presence = null;
  report.aiAnswers = null;
  report.rivals = { kind: "unmeasured", reason: "not_attempted", at: PASS_AT };
  report.stoppedReason = "time_ceiling";
  report.complete = false;
  return report;
}

const md5 = (report: unknown): string => createHash("md5").update(JSON.stringify(report)).digest("hex");

/** The row and `rescore_scan`'s guarded, path-level write, held here. */
function storeOf(report: Record<string, unknown>) {
  let row: StoredScanRow = {
    id: ZAPIER.id,
    domain: "zapier.com",
    createdAt: ZAPIER.createdAt,
    status: "degraded",
    score: ZAPIER.score,
    drivers: ZAPIER.drivers,
    md5: md5(report),
    report: structuredClone(report),
    siteId: null,
    isCurrent: true,
  };
  const written: ScanWrite[] = [];
  const store: FinishStore = {
    row: async () => structuredClone(row),
    homeReads: async () => [],
    siteName: async () => "Zapier",
    rivals: async () => null,
    async writeScan(w) {
      if (w.md5 !== row.md5) return false;
      written.push(w);
      const next = structuredClone(row.report) as Record<string, unknown>;
      const previous = next.previous ?? structuredClone(next);
      for (const change of w.changes) {
        let at = next as Record<string | number, unknown>;
        for (const key of change.path.slice(0, -1)) at = at[key] as Record<string | number, unknown>;
        at[change.path[change.path.length - 1]!] = JSON.parse(JSON.stringify(change.value)) as unknown;
      }
      const stored = { ...next, previous, rescoredAt: w.at, rescoredBy: w.by };
      row = { ...row, report: stored, md5: md5(stored), score: w.score, status: w.status };
      return true;
    },
  };
  return { store, written, row: () => row };
}

function serpFor(query: string): SerpResult {
  return {
    organic: [
      { position: 1, domain: "zapier.com", url: "https://zapier.com/", title: "Zapier" },
      { position: 2, domain: "make.com", url: "https://www.make.com/", title: `Make — ${query}` },
      { position: 3, domain: "n8n.io", url: "https://n8n.io/", title: "n8n" },
    ],
    aiOverview: { present: true, asynchronousAiOverview: true, referenceDomains: ["zapier.com", "make.com"] },
  };
}

function vendorOf(a: { answer?: (query: string) => Measured<SerpResult> | "throw" } = {}) {
  const asked: string[] = [];
  const opened: string[] = [];
  const vendor: FinishVendor = {
    async spend(scanId, body) {
      opened.push(scanId);
      return body({} as CostContext);
    },
    async read(_cost, r) {
      asked.push(r.query);
      const answer = a.answer?.(r.query) ?? measured(serpFor(r.query), NOW);
      if (answer === "throw") throw new Error("vendor down");
      if (answer.kind === "unmeasured") r.onFailure({ vendorFailure: "timeout" } as never);
      return answer;
    },
  };
  return { vendor, asked, opened };
}

const finish = (store: FinishStore, vendor: FinishVendor) => finishReads({ scanId: ZAPIER.id, now: NOW, version: "abc1234", untilMs: Infinity }, store, vendor);

it("names a paid cell with no settled failure, never one that said why it stayed unread", () => {
  const report = readStoredReport(zeroOfTwelve()) as StoredReport;
  const settled = { ...report, serps: report.serps.map((serp, i) => (i % 2 === 0 ? serp : unmeasured<SerpResult>("undeterminable", NOW, "timeout"))) };
  expect(unreadSearches(settled).map((s) => s.index)).toEqual([0, 2, 4, 6, 8, 10]);
});

describe("a pass with 0 of 12 read finishes to 12 of 12", () => {
  it("reads the twelve on the pass's ledger, merges them and scores the report", async () => {
    const db = storeOf(zeroOfTwelve());
    const v = vendorOf();
    const result = await finish(db.store, v.vendor);

    expect(result).toEqual({ finished: true, asked: 12, read: 12, written: true });
    expect(v.opened).toEqual([ZAPIER.id]);
    expect([...v.asked].sort()).toEqual([...KEYWORDS].sort());

    const after = readStoredReport(db.row().report) as StoredReport;
    expect(after.serps.filter((s) => s.kind === "measured")).toHaveLength(12);
    expect(after.aiAnswers?.measuredSearches).toBe(12);
    expect(after.aiAnswers?.rows).toHaveLength(12);
    expect(after.presence).not.toBeNull();
    expect(after.rivals.kind).toBe("measured");
    expect(db.written[0]).toMatchObject({ md5: md5(zeroOfTwelve()), by: "finish-reads@abc1234" });
  });

  it("reads in the town the pass was measured in", async () => {
    const leeds = { name: "Leeds", region: "West Yorkshire", location: "Leeds,West Yorkshire,England,United Kingdom" };
    const report = { ...zeroOfTwelve(), locale: { country: "GB", language: "en", place: leeds, placeFrom: "page_text" } };
    const locales: unknown[] = [];
    const v = vendorOf();
    const vendor: FinishVendor = { ...v.vendor, read: (cost, r) => (locales.push(r.locale), v.vendor.read(cost, r)) };
    await finish(storeOf(report).store, vendor);
    expect(locales).toHaveLength(12);
    for (const locale of locales) expect(locale).toEqual({ country: "GB", language: "en", place: leeds });
  });

  it("a report that changed under the write gets the same reads, bought once; one that keeps changing is retried", async () => {
    const db = storeOf(zeroOfTwelve());
    const v = vendorOf();
    let writes = 0;
    expect(await finish({ ...db.store, writeScan: async (w) => (writes += 1) > 1 && db.store.writeScan(w) }, v.vendor)).toMatchObject({ read: 12, written: true });
    expect(v.asked).toHaveLength(12);
    await expect(finish({ ...storeOf(zeroOfTwelve()).store, writeScan: async () => false }, v.vendor)).rejects.toThrow();
  });
});

describe("one attempt: a search that fails again stays unmeasured with its reason", () => {
  it("keeps the vendor's own kind on the cell, and a raise is undeterminable", async () => {
    const db = storeOf(zeroOfTwelve());
    const v = vendorOf({
      answer: (query) =>
        query === KEYWORDS[0] ? unmeasured("undeterminable", NOW) : query === KEYWORDS[1] ? "throw" : measured(serpFor(query), NOW),
    });
    expect(await finish(db.store, v.vendor)).toEqual({ finished: true, asked: 12, read: 10, written: true });
    expect(v.asked.filter((q) => q === KEYWORDS[0])).toHaveLength(1);
    const after = readStoredReport(db.row().report) as StoredReport;
    expect(after.serps[0]).toMatchObject({ kind: "unmeasured", reason: "undeterminable", because: "timeout" });
    expect(after.serps[1]).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
  });
});

describe("a weekly pass's searches whose queued task outlived its ceiling", () => {
  it("reads only those and writes them into the report", async () => {
    const report: Record<string, unknown> = { ...zeroOfTwelve() };
    report.serps = KEYWORDS.map((keyword, i) => (i < 5 ? measured(serpFor(keyword), NOW) : i === 10 ? unmeasured("not_attempted", NOW) : unmeasured("undeterminable", NOW, "deadline")));
    const db = storeOf(report);
    const v = vendorOf({ answer: (query) => (query === KEYWORDS[11] ? unmeasured("undeterminable", NOW) : measured(serpFor(query), NOW)) });
    expect(await finish(db.store, v.vendor)).toEqual({ finished: true, asked: 7, read: 6, written: true });
    expect([...v.asked].sort()).toEqual(KEYWORDS.slice(5).sort());
    expect((readStoredReport(db.row().report) as StoredReport).serps.filter((serp) => serp.kind !== "unmeasured")).toHaveLength(11);
  });

  it("a pass degraded only for reads still out is done once they are read; one a cap refused stays degraded", async () => {
    for (const capRefused of [false, true]) {
      const report: Record<string, unknown> = { ...zeroOfTwelve(), stoppedReason: "complete", complete: true, capRefused };
      report.serps = KEYWORDS.map((keyword, i) => (i < 5 ? measured(serpFor(keyword), NOW) : unmeasured("undeterminable", NOW, "deadline")));
      const db = storeOf(report);
      expect(await finish(db.store, vendorOf().vendor)).toMatchObject({ read: 7, written: true });
      expect(db.row().status).toBe(capRefused ? "degraded" : "done");
    }
  });

  it("a page question whose task outlived the pass is read to its own depth, and one read in time stands", async () => {
    const row = (search: string, cell: object) => ({ publicationId: search, liveUrl: `https://zapier.com/${search}`, question: { n: 13, wording: { source: "model", text: search }, search }, cell, engines: [{ engine: "ai_overview", cell }, { engine: "ai_mode", cell: { kind: "no_answer" } }], organic: null, depth: 30 });
    const inTime = row("read", { kind: "no_answer" });
    const pageQuestions = { measuredAt: PASS_AT, ownDomain: "zapier.com", tracked: 14, cap: 24, retired: [], rows: [row("late", { kind: "unmeasured", reason: "undeterminable" }), inTime] };
    const db = storeOf({ ...zeroOfTwelve(), serps: KEYWORDS.map((keyword) => measured(serpFor(keyword), NOW)), pageQuestions });
    const v = vendorOf();
    const depths: unknown[] = [];
    const vendor: FinishVendor = { ...v.vendor, read: (cost, r) => (depths.push([r.query, r.depth]), v.vendor.read(cost, r)) };
    expect(await finish(db.store, vendor)).toMatchObject({ asked: 1, read: 1, written: true });
    expect(depths).toEqual([["late", 30]]);
    const rows = (db.row().report as { pageQuestions: { rows: unknown[] } }).pageQuestions.rows;
    expect(rows[0]).toMatchObject({ cell: { kind: "answered", namesCustomer: true }, engines: [{ cell: { kind: "answered" } }, { cell: { kind: "no_answer" } }], organic: [{ position: 1 }, { position: 2 }, { position: 3 }] });
    expect(rows[1]).toEqual(inTime);
    expect(await finish(db.store, vendor)).toMatchObject({ asked: 0, written: false });
  });
});
