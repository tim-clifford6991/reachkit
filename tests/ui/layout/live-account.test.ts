// tests/ui/layout/live-account.test.ts — BUILD §2, §4.4–§4.7 (issue #206)
//
// The `/app` addresses each answer with their own screen, Settings states the
// account's own choices, and the accounts whose `/app` differs (week 0, an
// unconnected host, WordPress) are held to the layout law. The signed-in
// account's own screens are measured by `no-overflow.test.ts`.
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  getAccountCookie,
  getBaseURL,
  getUnconnectedAccountCookie,
  getWeekZeroAccountCookie,
  getWordPressUnconnectedAccountCookie,
  withPage,
} from "./browser";
import {
  checkContainment,
  checkNoClippingOrTruncation,
  checkNoHorizontalScroll,
  checkTypeFloor,
  MONO_FONT_FAMILY,
  SCROLL_CONTAINER_ALLOWLIST,
  TRUNCATION_ALLOWLIST,
} from "./checks";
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
import { WORDPRESS_UNCONNECTED_ACCOUNT, WORDPRESS_UNCONNECTED_DRAFT_ID } from "./seed-wordpress";
import { THIN_MARKET_ACCOUNT } from "./seed-thin-market";
import { copy } from "@/lib/presentation/copy";
import { widths } from "./widths";
import { sweepWidths } from "./matrix";

const APP_ROOT = path.resolve(__dirname, "../../../src/app");

/** The four §4.4–§4.7 addresses, taken from the same enumeration
 *  `layout.test.ts` sweeps rather than listed a second time here. */
const routes = enumerateRoutes(APP_ROOT, {
  accountCookie: getAccountCookie(),
}).filter((route) => route.path === "/app" || route.path.startsWith("/app/"));

/** UI-SPEC S13's `/app` (issue #353) — the same live branch, read for a
 *  customer whose deep pass has run and whose first weekly pass has not.
 *  Overview alone: every other address this account can reach is the screen
 *  the live routes above already sweep. */
const weekZeroRoutes = enumerateRoutes(APP_ROOT, {
  accountCookie: getWeekZeroAccountCookie(),
}).filter((route) => route.path === "/app");

/** `/app` for a customer whose hosted address waits for its record: the
 *  connect state in place of the tiles. */
const unconnectedRoutes = enumerateRoutes(APP_ROOT, {
  accountCookie: getUnconnectedAccountCookie(),
}).filter((route) => route.path === "/app");

/** `/app` for a customer whose WordPress was never connected: the head asks for it. */
const wordpressRoutes = enumerateRoutes(APP_ROOT, {
  accountCookie: getWordPressUnconnectedAccountCookie(),
}).filter((route) => route.path === "/app");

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

/** Checks 1-4 on the page as it rests, one list per check. */
async function checksOn(page: Page) {
  return [
    await page.evaluate(checkNoHorizontalScroll),
    await page.evaluate(checkContainment, { scrollContainerAllowlist: SCROLL_CONTAINER_ALLOWLIST }),
    await page.evaluate(checkNoClippingOrTruncation, {
      scrollContainerAllowlist: SCROLL_CONTAINER_ALLOWLIST,
      truncationAllowlist: TRUNCATION_ALLOWLIST,
      monoFontFamily: MONO_FONT_FAMILY,
    }),
    await page.evaluate(checkTypeFloor),
  ];
}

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
      "/app/ai-answers",
      "/app/calendar",
      "/app/costs",
      `/app/draft/${LIVE_DRAFT_ID}`,
      "/app/issues",
      "/app/pages",
      "/app/review",
      "/app/rivals",
      "/app/search",
      "/app/settings",
      "/app/settings/account",
      "/app/settings/pages",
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

describe(`week-0 sweep — S13, ${weekZeroRoutes.length} route(s) × ${sweepWidths().length} width(s)`, () => {
  it("Overview is what is swept, and it is enumerated not listed", () => {
    expect(weekZeroRoutes.map((route) => route.path)).toEqual(["/app"]);
  });

  it("the seeded accounts are distinct users, sites and domains", () => {
    // Not pedantry: the week-0 account first shipped carrying `SETUP_ACCOUNT`'s
    // own user id, site id *and* domain, and the way that surfaced was a
    // duplicate-key error from inside `seedSite` at global setup — a
    // failure that names Postgres rather than the mistake. Three sets of
    // four say which field collided, before any suite runs.
    const accounts = [LIVE_ACCOUNT, SETUP_ACCOUNT, WEEK_ZERO_ACCOUNT, UNCONNECTED_ACCOUNT, WORDPRESS_UNCONNECTED_ACCOUNT, THIN_MARKET_ACCOUNT];
    expect(new Set(accounts.map((a) => a.userId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.siteId)).size).toBe(accounts.length);
    expect(new Set(accounts.map((a) => a.domain)).size).toBe(accounts.length);
  });

  for (const route of weekZeroRoutes) {
    for (const width of sweepWidths()) {
      it(
        `${route.path} @ ${width}px reports no offender on checks 1-4, in week 0`,
        async () => {
          // The arm this exercises is the one nothing else can: a chart of
          // a single point, three tiles carrying a dash and a sentence
          // instead of a number, and a rivals card with one line and no
          // rows. Each is a different shape in the same box, and ADR-093's
          // law is that the content fits the box or the box changes.
          const offenders = await withPage(
            width,
            async (page) => {
              await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
              const results = await checksOn(page);
              return results.flat();
            },
            headersFor(route)
          );
          expect(offenders).toEqual([]);
        },
        PER_ROUTE_BROWSER_MS
      );
    }
  }
});

describe(`connect state — ${unconnectedRoutes.length} route(s) × ${sweepWidths().length} width(s)`, () => {
  it("Overview is what is swept, and it is enumerated not listed", () => {
    expect(unconnectedRoutes.map((route) => route.path)).toEqual(["/app"]);
  });

  for (const route of unconnectedRoutes) {
    for (const width of sweepWidths()) {
      it(
        `${route.path} @ ${width}px draws the connect state and reports no offender on checks 1-4`,
        async () => {
          const { drawn, offenders } = await withPage(
            width,
            async (page) => {
              await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
              const drawn = {
                connect: await page.locator('[data-testid="overview-connect"]').count(),
                record: await page.locator(`[data-testid="dns-record"][data-host="${UNCONNECTED_HOST}"]`).count(),
                tiles: await page.locator('[data-testid="overview-tiles"]').count(),
                when: await page.locator('[data-testid="shell-waiting-when"]').count(),
              };
              const results = await checksOn(page);
              return { drawn, offenders: results.flat() };
            },
            headersFor(route)
          );
          // The card's own record, and the provider guide's under "Help with this step".
          expect(drawn).toEqual({ connect: 1, record: 2, tiles: 0, when: 0 });
          expect(offenders).toEqual([]);
        },
        PER_ROUTE_BROWSER_MS
      );
    }
  }
});

/** The phone width the connect arms are proven at on every run, beside the sweep's own. */
const CONNECT_WIDTHS = [...new Set([390, ...sweepWidths()])];

describe("a host once live and broken now", () => {
  // The sweeps above are done with this account's row.
  beforeAll(() => sql(`update destinations set hostname_state = 'live', health_reason = 'unreachable' where site_id = '${UNCONNECTED_ACCOUNT.siteId}';`));

  for (const width of CONNECT_WIDTHS) {
    it(
      `/app @ ${width}px draws the broken card with its help open, and reports no offender on checks 1-4`,
      async () => {
        const route = unconnectedRoutes[0]!;
        const { drawn, offenders } = await withPage(
          width,
          async (page) => {
            await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
            await page.locator('[data-testid="connect-other"] > summary').click();
            const count = (id: string) => page.locator(`[data-testid="${id}"]`).count();
            const drawn = { connect: await count("overview-connect"), steps: await count("connect-steps"), word: await count("dns-state"), later: await count("overview-progress-later") };
            return { drawn, offenders: (await checksOn(page)).flat() };
          },
          headersFor(route)
        );
        expect(drawn).toEqual({ connect: 1, steps: 0, word: 0, later: 0 });
        expect(offenders).toEqual([]);
      },
      PER_ROUTE_BROWSER_MS
    );
  }
});

describe(`WordPress connect state — ${wordpressRoutes.length} route(s) × ${CONNECT_WIDTHS.length} width(s)`, () => {
  it("Overview is what is swept, and it is enumerated not listed", () => {
    expect(wordpressRoutes.map((route) => route.path)).toEqual(["/app"]);
  });

  for (const route of wordpressRoutes) {
    for (const width of CONNECT_WIDTHS) {
      it(
        `${route.path} @ ${width}px asks for WordPress, its action in view, and reports no offender on checks 1-4`,
        async () => {
          const { drawn, offenders } = await withPage(
            width,
            async (page) => {
              await page.goto(urlFor(route), { timeout: LIVE_NAVIGATION_MS });
              const action = page.getByRole("link", { name: copy("overview.connect.wordpress.action"), exact: true });
              const read = page.locator('[data-testid="overview-waiting-read"]');
              const inView = async (link: typeof action) => {
                const box = await link.boundingBox();
                return box !== null && box.x >= 0 && box.x + box.width <= width;
              };
              const drawn = {
                head: await page.locator('[data-testid="overview-head"] h1').textContent(),
                href: await action.getAttribute("href"),
                inView: await inView(action),
                read: await read.getAttribute("href"),
                readInView: await inView(read),
                progress: await page.locator('[data-testid="overview-progress-later"]').count(),
                record: await page.locator('[data-testid="dns-record"]').count(),
                tiles: await page.locator('[data-testid="overview-tiles"]').count(),
              };
              const results = await checksOn(page);
              return { drawn, offenders: results.flat() };
            },
            headersFor(route)
          );
          expect(drawn).toEqual({
            head: copy("overview.connect.head.ready"),
            href: "/app/settings/pages",
            inView: true,
            read: `/app/draft/${WORDPRESS_UNCONNECTED_DRAFT_ID}`,
            readInView: true,
            progress: 1,
            record: 0,
            tiles: 0,
          });
          expect(offenders).toEqual([]);
        },
        PER_ROUTE_BROWSER_MS
      );
    }
  }
});

it.each(["light", "dark"] as const)(
  "/app/calendar @ 390px in %s: an empty date's panel asks to connect WordPress, inside the viewport, with no offender on checks 1-4",
  async (theme) => {
    const { drawn, offenders } = await withPage(
      390,
      async (page) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto(`${getBaseURL()}/app/calendar`, { timeout: LIVE_NAVIGATION_MS });
        await page.locator('li[data-empty]:has([data-testid="cell-empty-line"]) button').first().click();
        const line = page.locator('[data-testid="day-panel"] [data-testid="day-empty-line"]');
        await line.waitFor();
        const box = await line.boundingBox();
        const drawn = { line: await line.textContent(), inView: box !== null && box.x >= 0 && box.x + box.width <= 390 };
        return { drawn, offenders: (await checksOn(page)).flat() };
      },
      { extraHTTPHeaders: { Cookie: getWordPressUnconnectedAccountCookie() } }
    );
    expect(drawn).toEqual({ line: copy("calendar.empty.customer-change-holds-pages.destination-pending-connect"), inView: true });
    expect(offenders).toEqual([]);
  },
  PER_ROUTE_BROWSER_MS
);
