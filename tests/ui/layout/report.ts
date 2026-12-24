// What the layout gate reports of one screen, for every suite that sweeps one: the layout checks and axe.
import type { Page } from "playwright";
import { expect } from "vitest";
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

/** Keeps the measured screen as a picture to read, on phone and desktop; a picture that fails is a log line, never an offender. */
async function photograph(page: Page, theme: "light" | "dark"): Promise<void> {
  const width = page.viewportSize()?.width;
  if (width !== NO_OVERFLOW_WIDTHS[0] && width !== NO_OVERFLOW_WIDTHS[2]) return;
  const test = expect.getState().currentTestName?.split(" > ").at(-1) ?? "screen";
  const name = test.replace(/, (light|dark)( and dark)?$/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  // A pull request measures one theme per width, and a reader needs both.
  for (const shown of PR_SWEEP ? NO_OVERFLOW_THEMES : [theme]) {
    try {
      await page.emulateMedia({ colorScheme: shown });
      await page.screenshot({ path: `zz-shots/${name}-${shown}.jpg`, type: "jpeg", quality: 70, fullPage: true, timeout: 10_000 });
    } catch (err) {
      console.warn(`no picture of ${name}, ${shown}: ${String(err)}`);
    }
  }
}

/**
 * One screen, at one width, in one theme, measured and audited.
 *
 * **The colour scheme is emulated before the navigation, never after.** A
 * theme switched on a loaded page repaints through the token transitions and
 * whatever is read then is whichever frame it landed on. `open` puts the
 * page in the state to measure, once it has settled.
 */
export async function reportOn(
  page: Page,
  url: string,
  theme: "light" | "dark",
  open?: (page: Page) => Promise<void>,
): Promise<string[]> {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.goto(url);
  await page.addStyleTag({ content: STILL });
  await settleForMeasurement(page);
  await open?.(page);
  const offenders = [...(await layoutOffenders(page)), ...(await axeOffenders(page))];
  await photograph(page, theme);
  return offenders.map((offender) => `${theme}: ${offender.check} — ${offender.element}`);
}
