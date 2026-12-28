// tests/scan/report/read.test.ts — issue #25.
//
// One indexed read off the partial unique index, a `null` that means "this
// domain has no report", and a version guard that fails loudly rather than
// handing back a blob this build cannot read.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";
import "../run/harness";

interface Recorded {
  table: string;
  columns: string;
  filters: [string, unknown][];
  limit: number | null;
}

const recorded: Recorded[] = [];
let answer: { data: unknown[] | null; error: { message: string } | null } = { data: [], error: null };

function builder(table: string) {
  const row: Recorded = { table, columns: "", filters: [], limit: null };
  recorded.push(row);
  const self = {
    select(columns: string) {
      row.columns = columns;
      return self;
    },
    eq(column: string, value: unknown) {
      row.filters.push([column, value]);
      return self;
    },
    is(column: string, value: unknown) {
      row.filters.push([column, value]);
      return self;
    },
    limit(n: number) {
      row.limit = n;
      return self;
    },
    then(resolve: (v: typeof answer) => unknown) {
      return Promise.resolve(answer).then(resolve);
    },
  };
  return self;
}

const table = fakeDb();
let seeded = false;
vi.mock("@/lib/db", () => ({
  dbAdmin: () => (seeded ? table.client : { from: builder }),
  db: () => ({ from: builder }),
}));

const { readCurrentReport, readSiteReport, readStoredReport, REPORT_VERSION } = await import("../../../src/lib/scan/report");
const { readLiveExamples } = await import("../../../src/app/(public)/_how/examples");
const { PREVIEW_HOST_SUFFIX } = await import("../../../src/lib/config/constants");
const { assembleReport } = await import("../../../src/lib/scan/store");
const { fullSections, AT } = await import("./fixtures");

/** What the row actually holds: the blob after a round trip through
 *  `jsonb`, where every `Date` is an ISO string. */
function asStoredJson(): unknown {
  return JSON.parse(JSON.stringify(assembleReport(fullSections())));
}

beforeEach(() => {
  recorded.length = 0;
  answer = { data: [], error: null };
});

describe("the read", () => {
  // Each row is written as `store_current_report` leaves it; `paid` rows still holding the old pointer are what stands before the backfill.
  const free = { id: "free", tier: "free", site_id: null, is_current: true, created_at: "1" };
  const paidA = { id: "a", tier: "deep", site_id: "A", is_current: false, created_at: "2" };
  const paidB = { id: "b", tier: "weekly", site_id: "B", is_current: false, created_at: "3" };
  it.each([
    ["free only", [free], "free", "free", "free"],
    ["paid only", [paidA], null, "a", null],
    ["paid holding the old pointer", [{ ...paidA, is_current: true }], null, "a", null],
    ["free then paid", [free, paidA], "free", "a", "free"],
    ["two accounts", [free, paidA, paidB], "free", "a", "b"],
    ["a later pass that failed", [free, paidA, { ...paidA, id: "f", status: "failed", created_at: "4" }], "free", "a", "free"],
  ])("%s: a visitor and each customer read their own scan", async (_name, rows, visitor, a, b) => {
    table.seed("scans", rows.map((row) => ({ domain: "example.com", status: "done", ...row, report: { ...(asStoredJson() as object), scanId: row.id } })));
    seeded = true;
    const site = (siteId: string) => readSiteReport({ siteId, domain: "example.com" });
    const read = [await readCurrentReport("example.com"), await site("A"), await site("B")];
    seeded = false;
    expect(read.map((report) => report?.scanId ?? null)).toEqual([visitor, a, b]);
  });

  it("the About page links to our own report only while its address shows one", async () => {
    const own = { domain: PREVIEW_HOST_SUFFIX, status: "done", report: {} };
    const linked = async (pointer: boolean) => {
      table.seed("scans", [{ ...own, ...free, is_current: pointer }, { ...own, ...paidA, is_current: !pointer }]);
      return (await readLiveExamples()).report;
    };
    seeded = true;
    const read = [await linked(false), await linked(true)];
    seeded = false;
    expect(read).toEqual([null, PREVIEW_HOST_SUFFIX]);
  });

  it.each([
    ["its domain's free scan", [free, paidA], "free"],
    ["no report where none is free", [paidA], undefined],
  ])("a lead captured on a paid scan is answered with %s", async (_name, rows, scanId) => {
    const id = "00000000-0000-4000-8000-000000000001";
    table.seed("scans", rows.map((row) => ({ domain: "example.com", status: "done", ...row, report: asStoredJson() })));
    table.seed("leads", [{ id, scan_id: "a", domain: "example.com", first_page_state: "notice_sent", first_page_failure: null }]);
    const { resolveFirstPage } = await import("../../../src/app/(public)/first-page/[leadId]/state");
    seeded = true;
    const state = await resolveFirstPage(id).finally(() => (seeded = false));
    expect(state && "scanId" in state ? state.scanId : undefined).toBe(scanId);
  });

  it("returns null for a domain with no current row, and for a row whose blob is null", async () => {
    expect(await readCurrentReport("example.com")).toBeNull();
    answer = { data: [{ report: null }], error: null };
    expect(await readCurrentReport("example.com")).toBeNull();
  });

  it("raises when the read itself failed — never null, which reads as 'no report'", async () => {
    answer = { data: null, error: { message: "connection reset" } };
    await expect(readCurrentReport("example.com")).rejects.toThrow(/connection reset/);
  });
});

describe("dates survive the round trip through jsonb", () => {
  it("revives every instant the blob carries", async () => {
    answer = { data: [{ report: asStoredJson() }], error: null };
    const report = await readCurrentReport("example.com");
    expect(report?.verdict.measuredAt).toBeInstanceOf(Date);
    expect(report?.verdict.measuredAt.getTime()).toBe(AT.getTime());
    expect(report?.aiAnswers?.measuredAt).toBeInstanceOf(Date);
    expect(report?.market.at).toBeInstanceOf(Date);
    expect(report?.serps[0]?.at).toBeInstanceOf(Date);
    expect(report?.robots.at).toBeInstanceOf(Date);
  });

  it("leaves a string that is not an instant exactly as written", async () => {
    answer = { data: [{ report: asStoredJson() }], error: null };
    const report = await readCurrentReport("example.com");
    expect(report?.domain).toBe("example.com");
    expect(report !== null && report.questions.kind !== "unmeasured" && report.questions.value[0]?.text).toBe(
      "What's the best user onboarding software?"
    );
  });
});

// Production rolls forward only: a newer blob is refused, naming both versions, and an older one reads as no report.
describe("the version guard", () => {
  it("throws on a blob this build does not know how to read", () => {
    const blob = { ...(asStoredJson() as Record<string, unknown>), version: REPORT_VERSION + 1 };
    expect(() => readStoredReport(blob)).toThrow(/not readable by this build/);
  });

  it("names both versions on a blob one ahead of this build — the failure stays diagnosable", () => {
    const ahead = REPORT_VERSION + 1;
    const blob = { ...(asStoredJson() as Record<string, unknown>), version: ahead };

    let message = "";
    try {
      readStoredReport(blob);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    // The version on disk and the version this build writes, both in the one
    // line: on 2026-09-17 they were what said an older build was serving
    // production, and nothing else in the log did.
    expect(message).toContain(`version ${ahead}`);
    expect(message).toContain(`expected ${REPORT_VERSION}`);
  });

  it("a blob an older version wrote reads as no report, so its address offers a scan and does not fail", async () => {
    answer = { data: [{ report: { ...(asStoredJson() as object), version: REPORT_VERSION - 1 } }], error: null };
    expect(await readCurrentReport("example.com")).toBeNull();
  });

  it("throws rather than returning null — null is indistinguishable from 'no report'", async () => {
    answer = { data: [{ report: { version: 99 } }], error: null };
    await expect(readCurrentReport("example.com")).rejects.toThrow(/not readable/);
  });

  it("throws on a blob that is not an object at all", () => {
    expect(() => readStoredReport("not a report")).toThrow(/not an object/);
  });
});
