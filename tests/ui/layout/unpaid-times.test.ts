// SPEC §3: while the paid check holds a site's pages, no screen states when one goes live.
// Paid shows the time on Overview, Calendar and the page in review; a failed payment and a lapsed term show none.
import { describe, expect, it } from "vitest";
import { getBaseURL, getUnpaidAccountCookie, withPage } from "./browser";
import { checkContainment, checkNoHorizontalScroll } from "./checks";
import { axeOffenders, NO_OVERFLOW_SCROLL_CONTAINERS, settleForMeasurement } from "./no-overflow";
import { sql } from "./seed";
import { UNPAID_ACCOUNT, UNPAID_DRAFT_ID } from "./seed-unpaid";

/** Each screen's publish time, by the element that carries it. */
const TIME_ON: Readonly<Record<string, string>> = {
  "/app": '[data-testid="overview-waiting"] time',
  "/app/calendar": '[data-testid="plan-week-time"]',
  [`/app/draft/${UNPAID_DRAFT_ID}`]: '[data-testid="draft-goes-live"]',
};

async function timesShown(): Promise<Record<string, number>> {
  const shown: Record<string, number> = {};
  await withPage(
    1280,
    async (page) => {
      for (const [path, selector] of Object.entries(TIME_ON)) {
        await page.goto(`${getBaseURL()}${path}`, { timeout: 15_000 });
        shown[path] = await page.locator(selector).count();
      }
    },
    { extraHTTPHeaders: { Cookie: getUnpaidAccountCookie() } }
  );
  return shown;
}

const NONE = Object.fromEntries(Object.keys(TIME_ON).map((path) => [path, 0]));

describe("a site that is not paid for states no publish time", () => {
  it("paid shows one on each screen; past_due and a lapsed term show none", async () => {
    expect(Object.entries(await timesShown()).filter(([, count]) => count === 0)).toEqual([]);
    sql(`update users set plan_status = 'past_due' where id = '${UNPAID_ACCOUNT.userId}';`);
    expect(await timesShown()).toEqual(NONE);
    sql(`update users set plan_status = 'active', paid_through = '2026-01-01T00:00:00.000Z' where id = '${UNPAID_ACCOUNT.userId}';`);
    expect(await timesShown()).toEqual(NONE);
  }, 180_000);

  it("access ended draws Settings' Ended arm with Start Again, no Resume and no route line, no overflow and no serious axe finding", async () => {
    sql(`update users set plan_status = 'canceled', paid_through = '2026-01-01', cancelled_at = '2026-01-01' where id = '${UNPAID_ACCOUNT.userId}';`);
    for (const width of [390, 768, 1023, 1280]) for (const theme of ["light", "dark"] as const) {
      const seen = await withPage(width, async (page) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.goto(`${getBaseURL()}/app/settings/account`, { timeout: 15_000 });
        await settleForMeasurement(page);
        const offenders = [...(await page.evaluate(checkNoHorizontalScroll)), ...(await page.evaluate(checkContainment, { scrollContainerAllowlist: NO_OVERFLOW_SCROLL_CONTAINERS })), ...(await axeOffenders(page))];
        const count = (id: string) => page.locator(`[data-testid="${id}"]`).count();
        return { ended: await count("billing-ended"), start: await count("action-start"), resume: await count("action-resume"), route: await count("billing-route"), offenders };
      }, { extraHTTPHeaders: { Cookie: getUnpaidAccountCookie() } });
      expect(seen, `${width}px ${theme}`).toEqual({ ended: 1, start: 1, resume: 0, route: 0, offenders: [] });
    }
  }, 600_000);

  it("paid with nothing saved in setup: Account opens to cancel, export and delete, and the rest of Settings goes to setup", async () => {
    sql(`update users set plan_status = 'active', paid_through = '2027-01-01', cancelled_at = null where id = '${UNPAID_ACCOUNT.userId}';`);
    sql(`update sites set domain = null, timezone = null, setup_completed_at = null where id = '${UNPAID_ACCOUNT.siteId}';`);
    // Supabase grants this by default; the gate's own Postgres does not.
    sql("grant all on danger_tickets to service_role;");
    const headers = { extraHTTPHeaders: { Cookie: getUnpaidAccountCookie() } };
    for (const width of [390, 768, 1280]) for (const theme of ["light", "dark"] as const) {
      const seen = await withPage(width, async (page) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.goto(`${getBaseURL()}/app/settings/account`, { timeout: 15_000 });
        await settleForMeasurement(page);
        const offenders = [...(await page.evaluate(checkNoHorizontalScroll)), ...(await page.evaluate(checkContainment, { scrollContainerAllowlist: NO_OVERFLOW_SCROLL_CONTAINERS })), ...(await axeOffenders(page))];
        const ids = ["leaving-frame", "billing-manage-note", "action-export", "action-delete_account", "action-unpublish_all", "billing-month", "settings-tabs"];
        const drawn = await Promise.all(ids.map((id) => page.locator(`[data-testid="${id}"]`).count()));
        return { path: new URL(page.url()).pathname, drawn, offenders };
      }, headers);
      expect(seen, `${width}px ${theme}`).toEqual({ path: "/app/settings/account", drawn: [1, 1, 1, 1, 0, 0, 0], offenders: [] });
    }
    const [settings, archives] = await withPage(1280, async (page) => {
      // The first answer, unfollowed, and before the delete export stores a cookie: either would drop the injected one.
      const first = page.waitForResponse((r) => new URL(r.url()).pathname === "/app/settings");
      await page.goto(`${getBaseURL()}/app/settings`, { timeout: 15_000 });
      const location = (await first).headers()["location"];
      await page.goto(`${getBaseURL()}/app/settings/account`, { timeout: 15_000 });
      return [location, await page.evaluate(() => Promise.all(["/api/export", "/api/danger/delete_account"].map((path) => fetch(path).then((r) => [r.status, r.headers.get("content-type")]))))] as const;
    }, headers);
    expect(archives).toEqual([[200, "application/zip"], [200, "application/zip"]]);
    expect(settings).toBe("/setup");
  }, 600_000);
});
