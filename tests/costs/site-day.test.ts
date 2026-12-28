// tests/costs/site-day.test.ts — issue 1478: the owner's cost page, from
// stored rows. Every figure is a sum of the rows it was read from; a charge
// nobody reported stays unreported; a customer's 30 days are set against what
// its price leaves, and its articles and scans add up to them; and the day is
// judged on billed spend where it is known.
import "../generate/env";
import { describe, expect, it } from "vitest";
import { customerOf, type CallRow } from "../../src/lib/costs/customer";
import { costPage, leftOf, type SiteDayRow, type VendorDay } from "../../src/lib/costs/site-day";

const NOW = new Date("2026-10-17T12:00:00.000Z");

function line(a: Partial<SiteDayRow> & Pick<SiteDayRow, "day" | "estimated_cents">): SiteDayRow {
  return {
    site_id: null,
    segment: "free",
    vendor: "dataforseo",
    activity: "free_scan",
    calls: 1,
    billed_cents: null,
    billed_calls: 0,
    judged_cents: a.billed_cents ?? a.estimated_cents,
    failed_calls: 0,
    timeout_calls: 0,
    ...a,
  };
}

const ROWS: SiteDayRow[] = [
  line({ day: "2026-10-17", site_id: "site-a", segment: null, activity: "weekly", calls: 10, estimated_cents: "30.0000", billed_cents: "27.0000", billed_calls: 10, judged_cents: "27.0000" }),
  line({ day: "2026-10-16", site_id: "site-a", segment: null, vendor: "anthropic", activity: "draft", calls: 5, estimated_cents: "15.0000", judged_cents: "15.0000" }),
  line({ day: "2026-10-16", estimated_cents: "6.0000", calls: 4, timeout_calls: 1 }),
  // Outside the week and inside the 30 days.
  line({ day: "2026-09-18", site_id: "site-a", segment: null, activity: "weekly", estimated_cents: "8.0000" }),
  // Outside both: not counted.
  line({ day: "2026-09-17", site_id: "site-a", segment: null, activity: "weekly", estimated_cents: "500.0000" }),
  line({ day: "2026-10-09", estimated_cents: "500.0000" }),
];

const VENDORS: VendorDay[] = [
  { vendor: "dataforseo", day: "2026-10-16", kind: "usage", billed_cents: "10.0000", currency: "usd" },
  { vendor: "stripe", day: "2026-09-01", kind: "fixed", billed_cents: "99", currency: "eur" },
];

const page = costPage({ now: NOW, rows: ROWS, vendorDays: VENDORS, domains: new Map([["site-a", "plumber-fixture.com"]]), testSites: new Set(["site-a"]) });

describe("the week", () => {
  it("is seven UTC days, and its total is the sum of their rows", () => {
    expect(page.days).toEqual(["2026-10-17", "2026-10-16", "2026-10-15", "2026-10-14", "2026-10-13", "2026-10-12", "2026-10-11"]);
    expect(page.total.estimatedCents).toBe(51);
    expect(page.total.judgedCents).toBe(48);
    expect(page.total.billedCents).toBe(27);
    expect(page.total.billedCalls).toBe(10);
  });

  it("names a site by its domain and a free scan by its segment, and a charge nobody reported stays unreported", () => {
    const site = page.siteDays.find((day) => day.who.kind === "site");
    expect(site?.who).toEqual({ kind: "site", siteId: "site-a", domain: "plumber-fixture.com" });
    const free = page.siteDays.find((day) => day.who.kind === "segment" && day.who.segment === "free");
    expect(free?.cell).toMatchObject({ billedCents: null, timeoutCalls: 1 });
  });
});

describe("a customer's 30 days", () => {
  it("are every row of them, set against what the price leaves after sales tax and card fees", () => {
    expect(page.customers).toHaveLength(1);
    expect(page.customers[0]).toMatchObject({ siteId: "site-a", paying: false, days: 30, cell: { judgedCents: 50 } });
    expect(page.customers[0]?.costEurCents).toBeCloseTo(50 / 1.0695, 6);
    // €119 holds €19 of tax and pays 2.2% + €0.25; €10 of cost leaves €87.132 of €100.
    const { netEurCents, leftEurCents } = leftOf(11900, 1000);
    expect([netEurCents, leftEurCents].map((value) => Number(value.toFixed(4)))).toEqual([10000, 8713.2]);
  });

  it("are set against the price Stripe charges, else the sign-up day's, a customer at a loss first", () => {
    const made = (day: string) => new Date(`${day}T12:00:00.000Z`);
    const payers = new Map([
      ["late", { since: made("2027-01-16"), chargedCents: 4900 }], // checkout before the price change, account after it
      ["back", { since: made("2026-11-01"), chargedCents: 7900 }], // cancelled, and back at the new price
      ["mute", { since: made("2026-11-01"), chargedCents: null }],
    ]);
    const rows = [["back", "900"], ["late", "5500"], ["mute", "800"], ["free", "9000"]].map(([site_id, estimated_cents]) => line({ day: "2027-01-20", site_id, segment: null, estimated_cents: estimated_cents! }));
    const read = costPage({ now: made("2027-01-20"), rows, vendorDays: [], domains: new Map(), payers });
    expect(read.customers.map((c) => [c.siteId, c.priceEurCents, c.priceRead, c.leftEurCents < 0])).toEqual([["late", 4900, true, true], ["free", 7900, false, true], ["back", 7900, true, false], ["mute", 4900, false, false]]);
  });

  it("split into articles, scans, edits and calls tied to no article, each call once", () => {
    const call = (a: Partial<CallRow>): CallRow => ({ scan_id: "week", draft_id: null, activity: "weekly", source: "serp/google/organic", cost_cents: "1.0000", billed_cents: null, ...a });
    const draft = { title: "A page", state: "published", scheduled_for: "2026-10-16", created_at: "2026-10-16T08:00:00Z", carried_cents: 0, test: null, correction: null };
    const read = customerOf({
      calls: [
        call({ billed_cents: "0.5000" }),
        call({ source: "topic-title" }),
        call({ activity: "draft" }),
        call({ activity: "draft", draft_id: "live", source: "generate.write", cost_cents: "20.0000" }),
        call({ activity: "draft", draft_id: "stopped", source: "generate.write", cost_cents: "10.0000" }),
        call({ activity: "draft", draft_id: "test", source: "generate.write", cost_cents: "90.0000" }),
        call({ activity: "draft", draft_id: "old", source: "generate.fit_check" }),
        call({ activity: "draft", draft_id: "link", source: "generate.link_back", cost_cents: "0.2000" }),
      ],
      drafts: [
        { ...draft, id: "live", cost_cents: "20.0000" },
        { ...draft, id: "stopped", state: "needs_attention", scheduled_for: null, created_at: "2026-10-15T08:00:00Z", cost_cents: "10.0000" },
        { ...draft, id: "test", state: "skipped", test: true, scheduled_for: null, cost_cents: "90.0000" },
        { ...draft, id: "old", scheduled_for: "2026-09-10", cost_cents: "31.0000" },
        { ...draft, id: "link", correction: { from: "live" }, cost_cents: "0.2000" },
      ],
      scans: [{ id: "week", tier: "weekly", status: "done", week_start: "2026-10-12", created_at: "2026-10-12T05:00:00Z", cost_cents: "2.0000", carried_cents: 0 }],
    });
    expect(read.articles.map((line) => [line.id, line.end, line.day])).toEqual([["live", "live", "2026-10-16"], ["test", "test", "2026-10-16"], ["stopped", "attention", "2026-10-15"], ["old", "live", "2026-09-10"]]);
    // A test write and an article partly paid for before these days are in the total and not in the average.
    expect(read.article).toEqual({ cents: 15, of: 2 });
    expect(read.scans).toMatchObject([{ kind: "weekly", end: "done", split: { aiCents: 1, searchCents: 0.5, totalCents: 1.5 } }]);
    expect([read.unassigned.totalCents, read.edits.split.totalCents, read.total.totalCents]).toEqual([1, 0.2, 123.7]);
  });
});

describe("against the vendors", () => {
  it("sets the vendor's own bill beside what the ledger recorded, and says nothing where it was not read", () => {
    const day = page.vendors.find((v) => v.day === "2026-10-16" && v.vendor === "dataforseo");
    expect(day).toEqual({ day: "2026-10-16", vendor: "dataforseo", recordedCents: 6, vendorBilledCents: 10, gapCents: 4 });
    const today = page.vendors.find((v) => v.day === "2026-10-17" && v.vendor === "dataforseo");
    expect(today?.vendorBilledCents).toBeNull();
    expect(today?.gapCents).toBeNull();
    expect(page.aiBilled).toBe(false);
  });
});

describe("the test sites' day", () => {
  it("judges each day on billed spend where it is known", () => {
    const today = page.capDays[0];
    expect(today).toMatchObject({ day: "2026-10-17", judgedCents: 27, state: "ok" });
    const spent = [line({ day: "2026-10-17", site_id: "site-a", segment: null, estimated_cents: "1100.0000" })];
    const over = costPage({ now: NOW, rows: spent, vendorDays: [], domains: new Map(), testSites: new Set(["site-a"]) });
    expect(over.capDays[0]?.state).toBe("over");
    // A customer's spend and a free scan's are not the test sites'.
    const customers = costPage({ now: NOW, rows: [...spent, line({ day: "2026-10-17", estimated_cents: "1100.0000" })], vendorDays: [], domains: new Map(), testSites: new Set() });
    expect(customers.capDays[0]).toMatchObject({ judgedCents: 0, state: "ok" });
  });
});

describe("the fixed costs", () => {
  it("are last month's, and a vendor that reported nothing is not a zero", () => {
    expect(page.fixedMonth).toBe("2026-09-01");
    expect(page.fixed.find((f) => f.vendor === "stripe")).toEqual({ vendor: "stripe", cents: 99, currency: "eur" });
    expect(page.fixed.find((f) => f.vendor === "vercel")?.cents).toBeNull();
  });
});
