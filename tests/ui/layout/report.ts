// What the layout gate reports of one screen, for every suite that sweeps one: the layout checks and axe.
import type { Page } from "playwright";
import { BAND_MIN } from "./bands";
import {
  checkContainment,
  checkNoClippingOrTruncation,
  checkNoHorizontalScroll,
  checkSurfaceContainer,
  CONTENT_MEASURE_PX,
  MONO_FONT_FAMILY,
  SURFACE_GUTTER_PX,
  type Offender,
} from "./checks";
import {
  axeOffenders,
  checkChartsResponsive,
  checkFixedBoxesFitViewport,
  EDGE_EPSILON_PX,
  NO_OVERFLOW_THEMES,
  NO_OVERFLOW_CLAMPED_TEXT,
  NO_OVERFLOW_SCROLL_CONTAINERS,
  NO_OVERFLOW_TEXT_SCROLLERS,
  NO_OVERFLOW_WIDTHS,
  PR_SWEEP,
  RECHARTS_CLASS,
  settleForMeasurement,
  STILL,
} from "./no-overflow";

/**
 * The three measurements and the chart rule, on whatever document the page
 * is currently showing.
 *
 * Checks 1-3 are `checks.ts`'s, unchanged and un-re-decided — including the
 * out-of-flow rule PR #942 corrects there, which this pass reads rather than
 * restates. The two beside them are this pass's own and neither overlaps a
 * check: `checkChartsResponsive` is `docs/DESIGN.md`'s chart rule, and
 * `checkFixedBoxesFitViewport` is the screen a fixed box is held to once
 * #942 has excused it from its parent.
 *
 * Check 5, the screen root's container, rides the same page; the type floor
 * (check 4) is not a merge gate.
 */
async function layoutOffenders(page: Page): Promise<Offender[]> {
  const results = [
    await page.evaluate(checkNoHorizontalScroll),
    await page.evaluate(checkContainment, {
      scrollContainerAllowlist: NO_OVERFLOW_SCROLL_CONTAINERS,
    }),
    await page.evaluate(checkNoClippingOrTruncation, {
      scrollContainerAllowlist: NO_OVERFLOW_TEXT_SCROLLERS,
      truncationAllowlist: NO_OVERFLOW_CLAMPED_TEXT,
      monoFontFamily: MONO_FONT_FAMILY,
    }),
    await page.evaluate(checkChartsResponsive, {
      wrapperClass: RECHARTS_CLASS.wrapper,
      surfaceClass: RECHARTS_CLASS.surface,
    }),
    // The other half of the out-of-flow rule #942 corrects in `checks.ts`:
    // a fixed box is held to the screen rather than to its parent, so the
    // screen is where it has to fit.
    await page.evaluate(checkFixedBoxesFitViewport, { epsilon: EDGE_EPSILON_PX }),
    await page.evaluate(checkSurfaceContainer, {
      bandMin: { medium: BAND_MIN.medium, wide: BAND_MIN.wide },
      gutterPx: SURFACE_GUTTER_PX,
      measurePx: CONTENT_MEASURE_PX,
    }),
    await page.evaluate(checkOneRootNoBrokenHref),
  ];
  return results.flat();
}

/** Exactly one `[data-surface]` root, and no href printed from a server function or error. Closure-free for `page.evaluate`. */
function checkOneRootNoBrokenHref(): Offender[] {
  const roots = document.querySelectorAll("[data-surface]").length;
  const broken = [...document.querySelectorAll("[href]")].map((el) => el.getAttribute("href") ?? "").filter((href) => href.includes("function(") || href.includes("Error("));
  return [
    ...(roots === 1 ? [] : [{ check: "one-surface-root", element: `${roots} [data-surface] roots` }]),
    ...broken.map((href) => ({ check: "broken-href", element: `[href="${href.slice(0, 80)}"]` })),
  ];
}

/** The tallest one picture is, so that text in it is still legible when the picture is read whole. */
const PICTURE_MAX_PX = 2000;

/** How tall the window must be to show the whole screen: the document, and what its scrolling panes still hide. Closure-free for `page.evaluate`. */
function wholeScreenHeight(): number {
  const hidden = [...document.querySelectorAll("*")]
    .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
    .map((el) => el.scrollHeight - el.clientHeight);
  return document.documentElement.scrollHeight + Math.max(0, ...hidden);
}

/** Keeps the measured screen as pictures to read, on phone and desktop; a picture that fails is a log line, never an offender. */
async function photograph(page: Page, screen: string, theme: "light" | "dark"): Promise<void> {
  const window = page.viewportSize();
  if (!window || (window.width !== NO_OVERFLOW_WIDTHS[0] && window.width !== NO_OVERFLOW_WIDTHS[2])) return;
  const { width } = window;
  const name = `${screen === "/" ? "landing" : screen} ${width}px`.replace(/[^a-z0-9]+/gi, "-").replace(/^-/, "");
  try {
    // An `/app` pane scrolls inside itself, so a full-page picture would stop at the window's edge.
    await page.setViewportSize({ width, height: await page.evaluate(wholeScreenHeight) });
    await settleForMeasurement(page);
    const height = await page.evaluate(wholeScreenHeight);
    await page.setViewportSize({ width, height });
    // A pull request measures one theme per width, and a reader needs both.
    for (const shown of PR_SWEEP ? NO_OVERFLOW_THEMES : [theme]) {
      await page.emulateMedia({ colorScheme: shown });
      for (let y = 0, part = 1; y < height; y += PICTURE_MAX_PX, part += 1) {
        const clip = { x: 0, y, width, height: Math.min(PICTURE_MAX_PX, height - y) };
        await page.screenshot({ path: `zz-shots/${name}-${shown}-${part}.jpg`, type: "jpeg", quality: 70, clip, timeout: 10_000 });
      }
    }
  } catch (err) {
    console.warn(`no picture of ${name}: ${String(err)}`);
  } finally {
    await page.setViewportSize(window).catch(() => undefined);
  }
}

/**
 * One screen, at one width, in one theme, measured and audited.
 *
 * **The colour scheme is emulated before the navigation, never after.** A
 * theme switched on a loaded page repaints through the token transitions and
 * whatever is read then is whichever frame it landed on. `open` puts the
 * page in the state to measure, once it has settled. `screen` names its pictures.
 */
export async function reportOn(
  page: Page,
  url: string,
  theme: "light" | "dark",
  screen: string,
  open?: (page: Page) => Promise<void>,
): Promise<string[]> {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.goto(url);
  await page.addStyleTag({ content: STILL });
  await settleForMeasurement(page);
  await open?.(page);
  const offenders = [...(await layoutOffenders(page)), ...(await axeOffenders(page))];
  await photograph(page, screen, theme);
  return offenders.map((offender) => `${theme}: ${offender.check} — ${offender.element}`);
}

/** One press on `path` answered with `a`, as a Server Function's own reply (`response.a`): nothing is written, so every width draws it, and the
 *  page's other calls to `path` get their own answers. */
export const answerWith = (page: Page, path: string, a: unknown): Promise<unknown> =>
  page.route(`**${path}`, (route) => (route.request().method() === "POST" ? route.fulfill({ contentType: "text/x-component", body: `0:${JSON.stringify({ a })}\n` }) : route.fallback()), { times: 1 });
