// A week partly measured is never whole, and an ended account is owed none.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DB, captureLog } from "./harness";
import { accountForWeek } from "@/lib/scan/weekly";
import { payingStore } from "../../account/billing/memory-store";
import { assembleReport } from "@/lib/scan/store";
import { fullSections, unreachedSections, AT } from "../report/fixtures";
import { setBillingStore } from "../../stores";

const SITE = "site-1";
const WEEK = "2026-09-07";
const NOW = new Date("2026-09-09T10:00:00Z"); // the Wednesday of that week

/** The blob as it is read back: `jsonb` out and dates revived by
 *  `readStoredReport`, which is what `readWeekScan` runs it through. */
function stored(sections = fullSections()): unknown {
  return JSON.parse(JSON.stringify(assembleReport({ ...sections, tier: "weekly" })));
}

function weekRow(over: Record<string, unknown>): void {
  DB.answer = (statement) =>
    statement.table === "scans" ? [{ id: "scan-1", status: "done", report: stored(), ...over }] : null;
}

let log: { lines: Record<string, unknown>[]; restore: () => void };

beforeEach(() => {
  DB.reset();
  DB.rows.set("sites", [{ id: SITE, domain: "example.com", timezone: "UTC" }]);
  setBillingStore(payingStore());
  log = captureLog();
});

afterEach(() => {
  setBillingStore(null);
  log.restore();
});

describe("a week that ran but could not measure everything is never complete", () => {
  it("returns partial with its date and the sections it did not reach", async () => {
    weekRow({ status: "degraded", report: stored(unreachedSections()) });
    const account = await accountForWeek({ siteId: SITE, weekStart: WEEK, now: NOW });
    expect(account.kind).toBe("partial");
    if (account.kind !== "partial") throw new Error("unreachable");
    expect(account.measuredAt).toEqual(AT);
    expect(account.unmeasured).toEqual(["on_page", "market", "rankings", "ai_answers", "rivals"]);
  });
});

describe("a site whose access has ended is owed no week, and is promised none", () => {
  it("returns not_owed, announcing no next measurement", async () => {
    DB.answer = (statement) => (statement.table === "scans" ? [] : null);
    setBillingStore(payingStore(() => false));
    const account = await accountForWeek({ siteId: SITE, weekStart: WEEK, now: NOW });
    expect(account).toEqual({ kind: "not_owed" });
  });
});
