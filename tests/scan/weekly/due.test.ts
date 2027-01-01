// Which sites the hourly tick measures: never an ended account, and a week once.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DB, captureLog } from "./harness";
import { dueSites } from "@/lib/scan/weekly";
import { payingStore } from "../../account/billing/memory-store";
import { setBillingStore } from "../../stores";

const MONDAY_0600_UTC = new Date("2026-09-07T06:00:00Z");
const LA = "America/Los_Angeles";

function site(id: string, zone: string) {
  return { id, domain: `${id}.example.com`, timezone: zone };
}

/** Every site's owner is paying, unless a suite says otherwise. */
function everyoneHasAccess(): void {
  setBillingStore(payingStore());
}

let log: { lines: Record<string, unknown>[]; restore: () => void };

beforeEach(() => {
  DB.reset();
  everyoneHasAccess();
  log = captureLog();
});

afterEach(() => {
  setBillingStore(null);
  log.restore();
});

describe("a site is selected only once its own local Monday and due hour arrive", () => {
  it("does not select the site at UTC−7 at that same instant — its own clock says Sunday", async () => {
    DB.rows.set("sites", [site("la-site", LA)]);
    expect(await dueSites(MONDAY_0600_UTC)).toEqual([]);
  });
});

describe("active access is billing's single gate, and nothing here is a second one", () => {
  it("a site whose access has ended is never selected, whatever its local weekday", async () => {
    DB.rows.set("sites", [site("utc-site", "UTC"), site("gone", "UTC")]);
    setBillingStore(payingStore((id) => id === "utc-site"));
    const due = await dueSites(MONDAY_0600_UTC);
    expect(due.map((s) => s.siteId)).toEqual(["utc-site"]);
  });
});

describe("a week already stamped is never measured twice, and a failed one is retried", () => {
  it("excludes a site that already carries a weekly row for the week it is in", async () => {
    DB.rows.set("sites", [site("utc-site", "UTC"), site("other", "UTC")]);
    DB.answer = (statement) =>
      statement.table === "scans" ? [{ site_id: "utc-site", week_start: "2026-09-07" }] : null;
    const due = await dueSites(MONDAY_0600_UTC);
    expect(due.map((s) => s.siteId)).toEqual(["other"]);
  });

  it("a week whose claim was released is selected at any hour of the site's own week, and only that one", async () => {
    DB.rows.set("sites", [site("released", "UTC"), site("measured", "UTC"), site("unclaimed", "UTC")]);
    DB.answer = (statement) =>
      statement.table === "scans"
        ? [
            { site_id: "released", week_start: "2026-09-07", status: "failed" },
            { site_id: "measured", week_start: "2026-09-07", status: "degraded" },
          ]
        : null;
    expect((await dueSites(new Date("2026-09-09T06:00:00Z"))).map((s) => s.siteId)).toEqual(["released"]);
    // The next Monday is a new week: the released row is last week's and the due hour decides again.
    expect((await dueSites(new Date("2026-09-14T05:00:00Z"))).map((s) => s.siteId)).toEqual([]);
  });

  it("a Monday hour no tick reached stays owed to a site measured or failed last week, and a new site waits", async () => {
    DB.rows.set("sites", [site("measured", "UTC"), site("failed-last", "UTC"), site("new-site", "UTC")]);
    DB.answer = (s) =>
      s.table === "scans"
        ? [
            { site_id: "measured", week_start: "2026-08-31", status: "done" },
            { site_id: "failed-last", week_start: "2026-08-31", status: "failed" },
          ]
        : null;
    expect((await dueSites(new Date("2026-09-07T10:41:00Z"))).map((s) => s.siteId)).toEqual(["measured", "failed-last"]);
  });
});
