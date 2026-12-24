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
const { assembleReport } = await import("../../../src/lib/scan/store");
const { fullSections, AT, PROFILE } = await import("./fixtures");
const { categoryOf } = await import("../../../src/lib/scan/sections");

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
    expect(report !== null && report.robots.kind !== "unmeasured" && report.robots.value.readAt).toBeInstanceOf(Date);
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

// ── The one upgrade beside the guard (issue #128) ────────────────────────
//
// `REPORT_VERSION` went 3 → 4 when every AI-answers row gained §6.2's
// three engine columns. A bare bump would have made every report already
// on disk unreadable — and `readStoredReport` throws rather than returning
// `null`, so that is a customer's report off its own address at deploy.
// The upgrade is the migration path the issue asks to be stated, and it is
// stated here, in the reader, because a stored blob has exactly one reader.

/** The same blob as `asStoredJson`, wound back to what version 6 wrote: no
 *  `siteIssues`, because the technical-issue checks did not exist (#570). */
function asVersion6Json(): Record<string, unknown> {
  const { siteIssues, ownRankedRows, ...blob } = asStoredJson() as Record<string, unknown>;
  void siteIssues;
  void ownRankedRows;
  return { ...blob, version: 6 };
}

/** The same blob as `asStoredJson`, wound back to what version 5 wrote:
 *  a verdict with no `factors` — the three the score is composed of, which
 *  version 6 keeps so the header strip can draw its bars (ruling 1b). */
function asVersion5Json(): Record<string, unknown> {
  const blob = asVersion6Json();
  const { factors, ...verdict } = blob.verdict as Record<string, unknown>;
  void factors;
  return { ...blob, version: 5, verdict };
}

/** The same blob as `asStoredJson`, wound back to what version 4 wrote:
 *  the two facts that had a second home each (#103), and which version 5
 *  drops — `category` beside the verdict strip, and `namedBrands` on every
 *  stored question. */
function asVersion4Json(): Record<string, unknown> {
  const blob = asVersion5Json();
  const answers = blob.aiAnswers as { rows: Record<string, unknown>[] };
  return {
    ...blob,
    version: 4,
    category: "user onboarding software",
    aiAnswers: {
      ...answers,
      rows: answers.rows.map((row) => ({
        ...row,
        question: { ...(row.question as Record<string, unknown>), namedBrands: ["appcues.com"] },
      })),
    },
  };
}

/** And wound back once more to version 3: no `engines` on any row. */
function asVersion3Json(): Record<string, unknown> {
  const blob = asVersion4Json();
  const answers = blob.aiAnswers as { rows: Record<string, unknown>[] };
  return {
    ...blob,
    version: 3,
    aiAnswers: {
      ...answers,
      rows: answers.rows.map((row) => {
        const { engines, ...rest } = row;
        void engines;
        return rest;
      }),
    },
  };
}

describe("a report written at version 3 is lifted, not refused", () => {
  it("gains the three engine columns, with the two nobody asked saying so", () => {
    const before = asVersion3Json();
    expect(JSON.stringify(before)).not.toContain("engines");

    const report = readStoredReport(before);
    expect(report.version).toBe(REPORT_VERSION);
    const rows = report.aiAnswers?.rows ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.engines.map((engine) => engine.engine)).toEqual(["ai_overview", "ai_mode", "chatgpt"]);
      // The AI-Overview column is the row's own measurement, carried
      // forward; the battery columns say nobody asked, which is exactly
      // true of a report written before anything did.
      expect(row.engines[0]?.cell).toEqual(row.cell);
      expect(row.engines[1]?.cell).toEqual({ kind: "unmeasured", reason: "not_attempted" });
      expect(row.engines[2]?.cell).toEqual({ kind: "unmeasured", reason: "not_attempted" });
    }
  });

  it("changes nothing else about the blob", () => {
    const before = asVersion3Json();
    const lifted = readStoredReport(before) as unknown as Record<string, unknown>;
    for (const key of Object.keys(before)) {
      // `category` is version 5's own removal (#103), asserted below;
      // `verdict` is version 6's own addition (#352), asserted below too.
      if (key === "version" || key === "aiAnswers" || key === "category" || key === "verdict") continue;
      expect(JSON.stringify(lifted[key])).toBe(JSON.stringify(before[key]));
    }
    const verdictBefore = before.verdict as Record<string, unknown>;
    const verdictAfter = lifted.verdict as Record<string, unknown>;
    for (const key of Object.keys(verdictBefore)) {
      expect(JSON.stringify(verdictAfter[key]), key).toBe(JSON.stringify(verdictBefore[key]));
    }
    const answersBefore = before.aiAnswers as Record<string, unknown>;
    const answersAfter = lifted.aiAnswers as Record<string, unknown>;
    for (const key of Object.keys(answersBefore)) {
      if (key === "rows") continue;
      expect(JSON.stringify(answersAfter[key])).toBe(JSON.stringify(answersBefore[key]));
    }
  });

  it("lifts a version-3 report whose AI-answers section is absent", () => {
    const before = { ...asVersion3Json(), aiAnswers: null };
    const report = readStoredReport(before);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.aiAnswers).toBeNull();
  });

  it("still revives dates after the lift", () => {
    const report = readStoredReport(asVersion3Json());
    expect(report.verdict.measuredAt).toBeInstanceOf(Date);
    expect(report.aiAnswers?.measuredAt).toBeInstanceOf(Date);
  });

  it("lifts version 2 for nobody — the chain starts at 3", () => {
    const blob = { ...asVersion3Json(), version: 2 };
    expect(() => readStoredReport(blob)).toThrow(/version 2 is not readable by this build/);
  });

  it("is lifted the whole way: a version-3 report lands at the current version, not at 4", () => {
    // The chain, asserted. A build that switched on the version rather than
    // stepping it would leave a version-3 report at 4 and then refuse it.
    const report = readStoredReport(asVersion3Json());
    expect(report.version).toBe(REPORT_VERSION);
    expect(REPORT_VERSION).toBeGreaterThan(4);
  });
});

// ── #103: version 4 → 5, the two second homes dropped ───────────────────
//
// Both members were derived at assembly by one function — `categoryOf` for
// the category, the answer cell for `namedBrands` — so no stored blob
// carries a value the surviving home does not already imply. Dropping them
// is therefore a migration and not a re-measurement, and a version-4 report
// renders exactly as it did.

describe("a report written at version 4 is lifted, not refused", () => {
  it("loses the second home of the category, and the market still names it", () => {
    const before = asVersion4Json();
    expect(before.category).toBe("user onboarding software");

    const report = readStoredReport(before);
    expect(report.version).toBe(REPORT_VERSION);
    expect((report as unknown as Record<string, unknown>).category).toBeUndefined();
    // The fact itself is untouched: it has one home and always did.
    expect(categoryOf(report.market)).toBe(PROFILE.category);
  });

  it("loses the third copy of the named brands, and the cell still holds them", () => {
    const before = asVersion4Json();
    const report = readStoredReport(before);
    const rows = report.aiAnswers?.rows ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect((row.question as unknown as Record<string, unknown>).namedBrands).toBeUndefined();
      // The brands live where they were measured.
      if (row.cell.kind === "answered") expect(row.cell.citedDomains).toBeDefined();
    }
  });

  it("changes nothing else about the blob", () => {
    const before = asVersion4Json();
    const lifted = readStoredReport(before) as unknown as Record<string, unknown>;
    for (const key of Object.keys(before)) {
      if (key === "version" || key === "aiAnswers" || key === "category" || key === "verdict") continue;
      expect(JSON.stringify(lifted[key]), key).toBe(JSON.stringify(before[key]));
    }
    const verdictBefore = before.verdict as Record<string, unknown>;
    const verdictAfter = lifted.verdict as Record<string, unknown>;
    for (const key of Object.keys(verdictBefore)) {
      expect(JSON.stringify(verdictAfter[key]), key).toBe(JSON.stringify(verdictBefore[key]));
    }
  });

  it("lifts a version-4 report whose AI-answers section is absent", () => {
    const before = { ...asVersion4Json(), aiAnswers: null };
    const report = readStoredReport(before);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.aiAnswers).toBeNull();
    expect((report as unknown as Record<string, unknown>).category).toBeUndefined();
  });

  it("still revives dates after the lift", () => {
    const report = readStoredReport(asVersion4Json());
    expect(report.verdict.measuredAt).toBeInstanceOf(Date);
  });
});

// ── #352: version 5 → 6, the verdict keeps the factors it computed ──────
//
// Ruling 1b of 2026-09-08 keeps the report header's three driver bars with
// their `n/10` values. `verdictOf` always computed the factors and dropped
// them; from version 6 the verdict stores them. A report written before it
// carries none, and none is invented: they arrive as unmeasured, and the
// header draws a dash where such a bar would be.
describe("a report written at version 5 is lifted, not refused", () => {
  it("gains the three factors, saying honestly that this report does not carry them", () => {
    const before = asVersion5Json();
    expect((before.verdict as Record<string, unknown>).factors).toBeUndefined();

    const report = readStoredReport(before);
    expect(report.version).toBe(REPORT_VERSION);
    for (const factor of ["foundations", "answerability", "presence"] as const) {
      const value = report.verdict.factors[factor];
      expect(value.kind).toBe("unmeasured");
      expect(value.kind === "unmeasured" && value.reason).toBe("undeterminable");
    }
  });

  it("leaves the score, the band and the limiting line exactly as they were", () => {
    const before = asVersion5Json();
    const report = readStoredReport(before) as unknown as Record<string, unknown>;
    const verdictBefore = before.verdict as Record<string, unknown>;
    const verdictAfter = report.verdict as Record<string, unknown>;
    for (const key of Object.keys(verdictBefore)) {
      expect(JSON.stringify(verdictAfter[key]), key).toBe(JSON.stringify(verdictBefore[key]));
    }
  });

  it("changes nothing else about the blob", () => {
    const before = asVersion5Json();
    const lifted = readStoredReport(before) as unknown as Record<string, unknown>;
    for (const key of Object.keys(before)) {
      if (key === "version" || key === "verdict") continue;
      expect(JSON.stringify(lifted[key]), key).toBe(JSON.stringify(before[key]));
    }
  });

  it("still revives dates after the lift — the unmeasured factors carry the verdict's own instant", () => {
    const report = readStoredReport(asVersion5Json());
    expect(report.verdict.measuredAt).toBeInstanceOf(Date);
    expect(report.verdict.factors.presence.at).toBeInstanceOf(Date);
  });
});

describe("a report written at version 6 is lifted, not refused", () => {
  it("carries no technical-issue checks — null, never nine zeros or reasons the pass never gave", () => {
    const report = readStoredReport(asVersion6Json());
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.siteIssues).toBeNull();
  });

  it("changes nothing else about the blob", () => {
    const before = asVersion6Json();
    const lifted = readStoredReport(before) as unknown as Record<string, unknown>;
    for (const key of Object.keys(before)) {
      if (key === "version") continue;
      expect(JSON.stringify(lifted[key]), key).toBe(JSON.stringify(before[key]));
    }
  });
});

describe("a report written at version 7 is lifted, not refused", () => {
  it("keeps every count and records no page addresses it never kept", () => {
    const current = asStoredJson() as Record<string, unknown>;
    const v7 = {
      ...current,
      version: 7,
      siteIssues: {
        pagesChecked: 2,
        stoppedBy: "complete",
        issues: [{ check: "page_titles", ran: true, count: 1, over: 2, unit: "pages", severity: "worth_fixing", doer: "reachkit_rewrites" }],
      },
    };
    const report = readStoredReport(v7);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.siteIssues?.checkedPages).toBeNull();
    expect(report.siteIssues?.issues[0]).toMatchObject({ count: 1, pages: null });
  });
});

describe("a report written at version 8 is lifted, not refused", () => {
  it("holds none of the site's own ranked rows — it never kept them, and none is invented", () => {
    const { ownRankedRows, ...current } = asStoredJson() as Record<string, unknown>;
    void ownRankedRows;
    const v8 = { ...current, version: 8 };
    const report = readStoredReport(v8);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.ownRankedRows).toEqual([]);
  });
});

// ── issue 866: version 9 → 10, the pass records the category it measured
//
// REQ-071's comparison reads the market a measurement was taken in. No
// stored report carried one, so a changed category was never seen as
// changed. A report written before this version carries `null` — never the
// inferred category, which would read as a change on every site whose
// confirmed and inferred categories differ.
describe("a report written at version 9 is lifted, not refused", () => {
  it("records no measured category — it never kept one, and none is inferred for it", () => {
    const { measuredCategory, ...current } = asStoredJson() as Record<string, unknown>;
    void measuredCategory;
    const v9 = { ...current, version: 9 };
    const report = readStoredReport(v9);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.measuredCategory).toBeNull();
    // The inferred category is still on the market section, and is not read
    // as the one the pass measured under.
    expect(report.market.kind).toBe("measured");
  });
});

// ── #919: version 10 → 11, the pass records SPEC §6's page questions
//
// A pass that ran before this version asked none, so the section arrives
// `null` — never an empty section, which would say a pass went looking for
// pages to ask for and found none, and never rows lifted out of the twelve,
// which are the market's questions and belong to no page.
describe("a report written at version 10 is lifted, not refused", () => {
  it("asked no page question — null, never an empty section", () => {
    const { pageQuestions, ...current } = asStoredJson() as Record<string, unknown>;
    void pageQuestions;
    const v10 = { ...current, version: 10 };
    const report = readStoredReport(v10);
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.pageQuestions).toBeNull();
  });

  it("changes nothing else about the blob", () => {
    const { pageQuestions, ...current } = asStoredJson() as Record<string, unknown>;
    void pageQuestions;
    const before: Record<string, unknown> = { ...current, version: 10 };
    const lifted = readStoredReport(before) as unknown as Record<string, unknown>;
    for (const key of Object.keys(before)) {
      if (key === "version") continue;
      expect(JSON.stringify(lifted[key]), key).toBe(JSON.stringify(before[key]));
    }
  });

  it("a version-11 blob's card gains the reuse member, claiming nothing (issue 715)", () => {
    const current = asStoredJson() as Record<string, unknown>;
    const card = { ...(current.aiAnswers as Record<string, unknown>) };
    delete card.reusedFrom;
    const report = readStoredReport({ ...current, version: 11, aiAnswers: card });
    expect(report.version).toBe(REPORT_VERSION);
    // `null`, not a date and not "these were fresh": a version-11 pass did
    // not record it, and nothing may be invented about what it read.
    expect(report.aiAnswers?.reusedFrom).toBeNull();
  });

  it("a version-11 blob with no card at all keeps none — no section is invented to carry the member", () => {
    const current = asStoredJson() as Record<string, unknown>;
    const report = readStoredReport({ ...current, version: 11, aiAnswers: null });
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.aiAnswers).toBeNull();
  });

  it("a version-12 report that blocked only training crawlers stops saying a reader is blocked (issue 1145)", () => {
    const current = asStoredJson() as Record<string, unknown>;
    const robots = current.robots as { value: Record<string, unknown> };
    const verdict = current.verdict as Record<string, unknown>;
    const report = readStoredReport({
      ...current,
      version: 12,
      robots: { ...robots, value: { ...robots.value, disallowsAll: false, disallowedAgents: { GPTBot: true, "Google-Extended": true } } },
      blockedAgents: ["GPTBot", "Google-Extended"],
      verdict: { ...verdict, blockedReaders: { kind: "measured", value: 2, at: verdict.measuredAt } },
    });
    expect(report.blockedAgents).toEqual([]);
    expect(report.verdict.blockedReaders).toMatchObject({ kind: "zero", value: 0 });
  });

  it("the chain steps one version at a time — a version-8 blob lands with every member since", () => {
    // Each upgrade lifts a blob exactly one version, so the chain applies
    // all of them. An upgrade that jumped to whatever this build writes
    // would skip every upgrade after it: a version-8 report would arrive
    // carrying the current version number and none of the members versions
    // 9, 10 and 11 add. Both were written that way before #919.
    const { ownRankedRows, measuredCategory, pageQuestions, ...current } = asStoredJson() as Record<string, unknown>;
    void ownRankedRows;
    void measuredCategory;
    void pageQuestions;
    const report = readStoredReport({ ...current, version: 8 });
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.ownRankedRows).toEqual([]);
    expect(report.measuredCategory).toBeNull();
    expect(report.pageQuestions).toBeNull();
  });
});

// ── The guard is one-way, and production is roll-forward-only (issue 887) ──
//
// The chain above lifts an old blob forward. Nothing lifts a blob back, so a
// build older than the blob — production pointed at an earlier deployment —
// fails on every report written since, rather than reading the members it
// happens to recognise. SPEC §2 Roll forward only records that as the ruling: roll
// forward only. These two pin the pair the ruling rests on — a newer blob is
// refused, diagnosably, and an older blob is still lifted — so that a change
// to either is a deliberate one.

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

  it("still lifts a blob from behind — forward is the direction that works", () => {
    const behind = readStoredReport(asVersion3Json());
    expect(behind.version).toBe(REPORT_VERSION);
  });

  it("throws rather than returning null — null is indistinguishable from 'no report'", async () => {
    answer = { data: [{ report: { version: 99 } }], error: null };
    await expect(readCurrentReport("example.com")).rejects.toThrow(/not readable/);
  });

  it("throws on a blob that is not an object at all", () => {
    expect(() => readStoredReport("not a report")).toThrow(/not an object/);
  });
});
