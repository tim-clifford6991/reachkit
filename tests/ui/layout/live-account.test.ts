// tests/ui/layout/live-account.test.ts — BUILD §2, §4.4–§4.7 (issue #206)
//
// The `/app` addresses each answer with their own screen, Settings states the
// account's own choices, and the accounts whose `/app` differs (week 0, a
// market too small, an unconnected or broken host) are held to the same
// checks and axe as every other screen. The signed-in
// account's own screens are measured by `no-overflow.test.ts`.
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  getAccountCookie,
  getBaseURL,
  getThinMarketAccountCookie,
  getUnconnectedAccountCookie,
  getWeekZeroAccountCookie,
  withPage,
} from "./browser";
import { noOverflowCasesFor } from "./no-overflow";
import { reportOn } from "./report";
import { enumerateRoutes, headersFor, urlFor as routeUrl } from "./routes";
import {
  LIVE_ACCOUNT,
  LIVE_DRAFT_ID,
  LIVE_PUBLISHING,
  SETUP_ACCOUNT,
  sql,
  UNCONNECTED_ACCOUNT,
  UNCONNECTED_HOST,
  WEEK_ZERO_ACCOUNT,
} from "./seed";
import { SWEEP_NOW } from "./seed-rows";
import { THIN_MARKET_ACCOUNT } from "./seed-thin-market";
import { widths } from "./widths";

const APP_ROOT = path.resolve(__dirname, "../../../src/app");

/** The four §4.4–§4.7 addresses, taken from the same enumeration
 *  `layout.test.ts` sweeps rather than listed a second time here. */
const routes = enumerateRoutes(APP_ROOT, {
  accountCookie: getAccountCookie(),
}).filter((route) => route.path === "/app" || route.path.startsWith("/app/"));

const byTestId = (id: string): string => `[data-testid="${id}"]`;

/** The owner's walk with a test customer: its free scan is what the page finds it by. */
const WALK = "rk-0123456789abcdef.test";
const walkScan = (status: string, at: string): void =>
  sql(`insert into scans (domain, tier, status, created_at) values ('${WALK}', 'free', '${status}', '${at}');`);

/** The `/app` states the signed-in account never shows, each with what it must draw, so a sweep of the wrong screen fails. */
const STATES: readonly {
  name: string;
  path?: string;
  cookie: () => string;
  draws: Readonly<Record<string, number>>;
  /** Moves the account's row into the state; the states run in order. */
  before?: () => void;
  open?: (page: Page) => Promise<void>;
}[] = [
  {
    name: "week 0",
    cookie: getWeekZeroAccountCookie,
    draws: { [byTestId("overview-tiles")]: 1, [byTestId("overview-connect")]: 0 },
  },
  {
    name: "market too small",
    cookie: getThinMarketAccountCookie,
    draws: { [byTestId("shell-onboarding-notice")]: 1, [byTestId("category-choice")]: 1 },
  },
  {
    name: "address not connected",
    cookie: getUnconnectedAccountCookie,
    // Two records: the card's own, and the provider guide's under "Help with this step".
    draws: {
      [byTestId("overview-connect")]: 1,
      [`${byTestId("dns-record")}[data-host="${UNCONNECTED_HOST}"]`]: 2,
      [byTestId("overview-tiles")]: 0,
      [byTestId("shell-waiting-when")]: 0,
    },
  },
  {
    name: "address once live and broken now",
    cookie: getUnconnectedAccountCookie,
    before: () => sql(`update destinations set hostname_state = 'live', health_reason = 'unreachable' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`),
    open: (page) => page.locator(`${byTestId("connect-other")} > summary`).click(),
    draws: {
      [byTestId("overview-connect")]: 1,
      [byTestId("connect-steps")]: 0,
      [byTestId("dns-state")]: 0,
      [byTestId("overview-progress-later")]: 0,
    },
  },
  {
    name: "test customer waiting for its scan",
    path: "/app/test-customer",
    cookie: getAccountCookie,
    before: () => walkScan("running", SWEEP_NOW),
    draws: { [`${byTestId("test-customer")} [role=status]`]: 1, [`${byTestId("test-customer")} button`]: 0 },
  },
  {
    name: "test customer at its next step",
    path: "/app/test-customer",
    cookie: getAccountCookie,
    before: () =>
      sql(`update scans set status = 'done' where domain = '${WALK}';
        insert into ops_events (kind, code, read, at) values ('test_customer_unstored', 'free_page', '${WALK}', '${SWEEP_NOW}');`),
    draws: { [`${byTestId("test-customer")} button[type=submit]:visible`]: 1, [`${byTestId("test-customer")} dialog[open]`]: 0 },
  },
  {
    name: "test customer about to be deleted",
    path: "/app/test-customer",
    cookie: getAccountCookie,
    open: (page) => page.locator(`${byTestId("test-customer")} button[aria-haspopup=dialog]`).click(),
    draws: { [`${byTestId("test-customer")} dialog[open]`]: 1 },
  },
];

/**
 * How long a live `/app` screen may take to answer before this suite calls
 * it a hang.
 *
 * A parameter, chosen here rather than pinned in `constants.ts` on the
 * grounds `gate-state.ts` states for its own: it bounds one suite's
 * navigation, is read by nothing else, and lives in one file. Generous
 * against a local Postgres and a cold Next server, short against a read
 * that will never answer.
 */
const LIVE_NAVIGATION_MS = 15_000;

/** The whole `it`, including a Chromium launch. `layout.test.ts` states
 *  why this is far wider than the navigation bound above. */
const PER_ROUTE_BROWSER_MS = 60_000;

function urlFor(route: { path: string; host?: string }): string {
  const baseURL = getBaseURL();
  if (!baseURL) {
    throw new Error(
      "tests/ui/layout/live-account.test.ts: a route was enumerated but no app server is running."
    );
  }
  return routeUrl(baseURL, route);
}

describe(`the signed-in account — ${routes.length} route(s)`, () => {
  // 2026-09-21, issue #976: this row is a snapshot of what the enumerator
  // returns, and the redesign (#908) turned four addresses into thirteen —
  // Settings became seven tabbed addresses and the Overview's modules each
  // got one. The list grows with the tree, which is the point of it: the
  // sweep reaching a new screen is something somebody decides, here, rather
  // than something that happens.
  it("every address of the account tree is what is swept, and they are enumerated not listed", () => {
    expect(routes.map((route) => route.path).sort()).toEqual([
      "/app",
      "/app/calendar",
      "/app/costs",
      `/app/draft/${LIVE_DRAFT_ID}`,
      "/app/issues",
      "/app/pages",
      "/app/review",
      "/app/rivals",
      "/app/settings",
      "/app/settings/account",
      "/app/settings/pages",
      "/app/test-customer",
    ]);
  });

  it(
    "each address answers itself with its own screen — not a redirect, and not an error page",
    async () => {
      // Four screens, four live reads, once each under a browser. An
      // address that redirected would land on `/signin` or `/setup` and
      // this fails naming it; an address whose read hung would fail on the
      // navigation bound instead of quietly measuring a spinner.
      //
      // **And the screen is the app's, not Next's** (issue #295). A page
      // component that throws is answered by Next's own error document,
      // which keeps the address it was asked for — so the path alone said
      // nothing, and `/app/calendar` was that error page on every live
      // request for the whole life of this suite without one assertion here
      // noticing. Two things distinguish the two documents and both are
      // read below: the app's screen root, which every `(account)` layout
      // writes, and the app's stylesheet, which the error document carries
      // none of. Checks 1-4 above are what *caught* it, and only by
      // accident and only sometimes: check 4 reads `--t-eyebrow` and fails
      // where it is undeclared, but only when the throw beat the streamed
      // shell out of the door. That is why a deterministic break arrived as
      // a flake, and why the plain statement of it belongs here.
      for (const route of routes) {
        const answer = await withPage(
          widths()[0],
          async (page) => {
            await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
            return {
              landed: new URL(page.url()).pathname,
              screenRoots: await page.evaluate(
                () => document.querySelectorAll("[data-surface]").length
              ),
              typeFloor: await page.evaluate(() =>
                getComputedStyle(document.documentElement).getPropertyValue("--t-eyebrow").trim()
              ),
            };
          },
          headersFor(route)
        );
        expect(answer.landed, `${route.path} did not answer itself`).toBe(route.path);
        expect(
          answer.screenRoots,
          `${route.path} answered with no screen root — Next's error page, not this app's`
        ).toBe(1);
        expect(
          answer.typeFloor,
          `${route.path} answered a document with no app stylesheet on it`
        ).not.toBe("");
      }
    },
    PER_ROUTE_BROWSER_MS * 4
  );

  it(
    "Settings states the settings this account chose, read from its row (#228)",
    async () => {
      async function textOf(path: string): Promise<string> {
        return withPage(
          widths()[0],
          async (page) => {
            await page.goto(`${getBaseURL()}${path}`, { timeout: LIVE_NAVIGATION_MS });
            return page.evaluate(() => document.body.innerText);
          },
          headersFor({ path, cookie: getAccountCookie() })
        );
      }

      // Chosen, and seeded as such: the veto window, and the publish time its line shows in the boards' form.
      const publishing = await textOf("/app/settings/pages");
      expect(publishing).toContain(String(LIVE_PUBLISHING.vetoHours));
      expect(publishing).toContain("7:30 AM");

      expect(await textOf("/app/settings")).toContain(LIVE_ACCOUNT.domain);
    },
    PER_ROUTE_BROWSER_MS * 3
  );
});

describe("a customer's first week, and a market too small", () => {
  it("the seeded accounts are distinct users, sites and domains", () => {
    const accounts = [LIVE_ACCOUNT, SETUP_ACCOUNT, WEEK_ZERO_ACCOUNT, UNCONNECTED_ACCOUNT, THIN_MARKET_ACCOUNT];
    expect(new Set(accounts.map((a) => a.userId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.siteId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.domain)).size).toBe(accounts.length);
  });

  for (const state of STATES) {
    describe(state.name, () => {
      if (state.before) beforeAll(state.before);

      // The main sweep's own widths, themes, checks and axe.
      const screen = state.path ?? "/app";
      for (const { width, themes } of noOverflowCasesFor(screen)) {
        it.concurrent(
          `${screen}, ${state.name} @ ${width}px, ${themes.join(" and ")}`,
          async () => {
            const route = { path: screen, cookie: state.cookie() };
            const seen = await withPage(
              width,
              async (page) => {
                const offenders: string[] = [];
                for (const theme of themes) offenders.push(...(await reportOn(page, urlFor(route), theme, `${screen}, ${state.name}`, state.open)));
                const drawn: Record<string, number> = {};
                for (const selector of Object.keys(state.draws)) drawn[selector] = await page.locator(selector).count();
                return { drawn, offenders };
              },
              headersFor(route)
            );
            expect(seen).toEqual({ drawn: state.draws, offenders: [] });
          },
          PER_ROUTE_BROWSER_MS * themes.length
        );
      }
    });
  }
});
