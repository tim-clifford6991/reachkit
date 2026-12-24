// tests/ui/layout/no-overflow.test.ts — the merge gate issue #910 asks for
//
// `docs/DESIGN.md`, "Layout that cannot overflow" (owner, 2026-09-20, #908):
// "No element is wider than its container and no text is clipped by its card
// at 390, 768 and 1280 pixels, in light and dark. CI renders every route at
// those widths and fails on either; `@axe-core/playwright` runs in the same
// pass."
//
// **The one layout check.** It also holds the screen root's own container
// (check 5) and the one-root, no-broken-href read, so no second sweep walks
// the same tree for the same property.
//
// It blocks merge and measures a hydrated page: every navigation in this
// project waits for the client runtime, the webfont and the charts.
//
// **No pixel baseline.** `docs/DESIGN.md` forbids one as a merge gate. The
// pictures `report.ts` keeps are for reading and compared with nothing; every
// failure here is a sentence naming an element.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAccountCookie, getBaseURL, getSetupAccountCookie, withPage } from "./browser";
import {
  APP_SHELL_MD_LG_WIDTH,
  HYDRATION_MARKER,
  NO_OVERFLOW_THEMES,
  NO_OVERFLOW_WIDTHS,
  noOverflowCasesFor,
  noOverflowRoutes,
  PR_SWEEP,
  settleForMeasurement,
} from "./no-overflow";
import { reportOn } from "./report";
import { headersFor, urlFor as routeUrl, type EnumeratedRoute } from "./routes";

/** A pull request sweeps one theme per width; the nightly run sweeps both. */
const SWEPT_THEMES = PR_SWEEP ? "one theme per width (pull request)" : `${NO_OVERFLOW_THEMES.length} theme(s)`;

const APP_ROOT = path.resolve(__dirname, "../../../src/app");

const routes = noOverflowRoutes(APP_ROOT, {
  account: getAccountCookie(),
  setup: getSetupAccountCookie(),
});

console.log(
  `tests/ui/layout/no-overflow.test.ts: ${routes.length} route(s) × ` +
    `${NO_OVERFLOW_WIDTHS.length} width(s) (and /app at ${APP_SHELL_MD_LG_WIDTH}px) × ${SWEPT_THEMES}`,
);

/** One browser launch, two navigations, two axe runs and three checks on
 *  each. `withPage` launches its own Chromium per call — `browser.ts`'s
 *  header says why it cannot share one — so the wall clock here is browser
 *  startup plus two cold route compiles, not the assertions. Per-`it` and
 *  generous. */
const PER_ROUTE_BROWSER_MS = 180_000;

function urlFor(route: EnumeratedRoute): string {
  const baseURL = getBaseURL();
  if (!baseURL) {
    throw new Error(
      "tests/ui/layout/no-overflow.test.ts: a route was enumerated but no app server is running " +
        "(browser.ts only starts one when enumerateRoutes() finds a route at globalSetup time).",
    );
  }
  return routeUrl(baseURL, route);
}

describe(`no overflow, no clipping, axe clean — ${routes.length} route(s) × ${NO_OVERFLOW_WIDTHS.length} width(s) (and /app at ${APP_SHELL_MD_LG_WIDTH}px) × ${SWEPT_THEMES}`, () => {
  it("states what it swept, explicitly, and sweeps the tree rather than a list of its own (rule 5.5)", () => {
    // The premise, as an assertion: this gate is in scope for a screen added
    // later because it asks `routes.ts`, exactly as the two sweeps beside it
    // do. A hand-kept list here would silently stop covering the newest
    // screen, which is the whole failure this issue exists to close.
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.map((r) => r.path)).toEqual([...new Set(routes.map((r) => r.path))]);
    // And the two setup addresses are swept as the founder who can reach
    // them — stated here, because an account route swept through the wrong
    // door measures a redirect and reports it as a clean screen.
    const setup = routes.filter((r) => r.path.startsWith("/setup"));
    expect(setup.length).toBeGreaterThan(0);
    expect(setup.every((r) => r.cookie === getSetupAccountCookie())).toBe(true);
  });

  it(
    `a hydrated document carries <${HYDRATION_MARKER}>, so the waits above are not no-ops`,
    async () => {
      // `settleForMeasurement` waits for this element and moves on if it
      // never comes, because a timeout says less than the checks do. That
      // tolerance is only safe while the signal is real: a Next.js upgrade
      // that stopped emitting it would turn every wait in this pass into a
      // no-op and every chart into an empty frame, silently. This is the
      // test that would go red instead.
      const found = await withPage(NO_OVERFLOW_WIDTHS[2], async (page) => {
        await page.goto(urlFor({ path: "/" }));
        await settleForMeasurement(page);
        return page.evaluate((name) => document.querySelector(name) !== null, HYDRATION_MARKER);
      });
      expect(found).toBe(true);
    },
    PER_ROUTE_BROWSER_MS,
  );

  // `RK_LAYOUT_PART` is `n/m` on a CI runner that holds one share; unset, every case runs.
  const [part, parts] = (process.env.RK_LAYOUT_PART ?? "1/1").split("/").map(Number) as [number, number];
  let dealt = 0;
  const here = () => dealt++ % parts === part - 1;

  for (const route of routes) {
    // An `/app` screen is swept once more between `md` and `lg`, where it
    // wears the phone shell (issue 1484, `noOverflowWidthsFor`).
    for (const { width, themes } of noOverflowCasesFor(route.path)) {
      if (!here()) continue;
      it.concurrent(
        `${route.path} @ ${width}px, ${themes.join(" and ")}`,
        async () => {
          const found = await withPage(
            width,
            async (page) => {
              const lines: string[] = [];
              for (const theme of themes) {
                lines.push(...(await reportOn(page, urlFor(route), theme, route.path)));
              }
              return lines;
            },
            headersFor(route),
          );
          expect(found, `${route.path} at ${width}px:\n${found.join("\n")}`).toEqual([]);
        },
        PER_ROUTE_BROWSER_MS,
      );
    }
  }

  // The launch offer's later arms: a page served before them reaches them only through the browser's clock.
  const offerRoutes = routes.filter((r) => r.path === "/" || r.path === "/pricing" || r.path === routes.find((s) => s.path.startsWith("/scan/"))?.path);
  for (const [arm, at] of [["last week", "2026-12-29T12:00:00Z"], ["after", "2027-01-01T01:00:00Z"]] as const) {
    for (const route of offerRoutes) {
      for (const width of [NO_OVERFLOW_WIDTHS[0], NO_OVERFLOW_WIDTHS[2]]) {
        if (!here()) continue;
        it.concurrent(
          `${route.path} @ ${width}px, the launch offer ${arm}`,
          async () => {
            const found = await withPage(width, async (page) => (await page.clock.setFixedTime(new Date(at)), reportOn(page, urlFor(route), "light", `${route.path === "/" ? "landing" : route.path}, offer ${arm}`)), headersFor(route));
            expect(found, `${route.path} at ${width}px, ${arm}:\n${found.join("\n")}`).toEqual([]);
          },
          PER_ROUTE_BROWSER_MS,
        );
      }
    }
  }
});
