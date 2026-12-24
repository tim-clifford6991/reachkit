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
  NO_OVERFLOW_CLAMPED_TEXT,
  NO_OVERFLOW_SCROLL_CONTAINERS,
  NO_OVERFLOW_TEXT_SCROLLERS,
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
  return offenders.map((offender) => `${theme}: ${offender.check} — ${offender.element}`);
}
