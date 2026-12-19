"use client";
// The public pages' motion, in one leaf: what starts below the screen moves once, as it comes into view. What is in view
// when it is first seen never moves, so a document load paints still; with no script or under reduced motion nothing does.
import { useEffect } from "react";
import { move, still } from "@/ui/motion";

/** A `rise` column's parts, a list's cards each on its own; on a library page its sections. */
const RISES = "main .rise > :not(ul.grid, ol.grid), main .rise > :is(ul, ol).grid > li, main > article section:not(section section)";
/** The Start of an ask, which is always a card; the Starts that stand alone stay still. */
const STARTS = "main .card [data-ask]";
const SCORE = "[data-score]";
const SECONDS = "[data-seconds]";

const PULSE = { duration: 1600, iterations: 3 };
const TICK_MS = 350;
/** Nothing that moves by itself moves for longer (WCAG 2.2.2). */
const CALM_AFTER_MS = 5000;

/** Each new second settles into its place, then the figures change plainly. */
function tick(el: Element): void {
  const beat = new MutationObserver(() => move(el, { translate: ["0 -35%", "0 0"], opacity: [0.15, 1] }, { duration: TICK_MS }));
  beat.observe(el, { characterData: true, childList: true, subtree: true });
  setTimeout(() => beat.disconnect(), CALM_AFTER_MS - TICK_MS);
}

export function Motion(): null {
  useEffect(() => {
    if (still()) return;
    const found = new WeakSet<Element>();
    const below = new WeakSet<Element>();
    /** The Starts in view that have not pulsed; they take turns. */
    const waiting = new Set<Element>();
    let pulsing: { el: Element; run: Animation } | null = null;

    const pulse = (): void => {
      const [el] = waiting;
      if (pulsing !== null || el === undefined) return;
      waiting.delete(el);
      // In the button's own colour, so it shows on the purple band too; added, so the button keeps its own edge.
      const from = getComputedStyle(el).backgroundColor;
      const run = move(el, { boxShadow: [`0 0 0 0 color-mix(in oklab, ${from} 60%, transparent)`, "0 0 0 16px transparent"] }, { ...PULSE, composite: "add" });
      if (run === null) return;
      pulsing = { el, run };
      run.onfinish = run.oncancel = () => {
        pulsing = null;
        views.unobserve(el);
        pulse();
      };
    };

    const views = new IntersectionObserver(
      (entries) => {
        let order = 0;
        for (const { target, isIntersecting, intersectionRatio, boundingClientRect } of entries) {
          const el = target as HTMLElement;
          const rises = el.matches(RISES);
          if (!below.has(el)) {
            if (isIntersecting || boundingClientRect.bottom < 0) {
              views.unobserve(el);
              continue;
            }
            below.add(el);
            // Set back while out of view, so nothing jumps as it comes in.
            if (rises) el.style.translate = "0 8px";
            if (el.matches(SCORE)) {
              el.classList.add("animate-ring");
              el.style.animationPlayState = "paused";
            }
            continue;
          }
          const whole = intersectionRatio >= 0.9;
          if (el.matches(STARTS)) {
            if (whole && pulsing?.el !== el) waiting.add(el);
            if (!isIntersecting) waiting.delete(el);
            if (!isIntersecting && pulsing?.el === el) pulsing.run.cancel();
            pulse();
          } else if (rises ? isIntersecting : whole) {
            views.unobserve(el);
            if (rises) {
              el.style.translate = "";
              move(el, { translate: ["0 8px", "0 0"] }, { duration: 600, delay: Math.min(order++, 6) * 60, fill: "backwards" });
            } else if (el.matches(SCORE)) el.style.animationPlayState = "";
            else tick(el);
          }
        }
      },
      { threshold: [0, 0.9] }
    );

    let frame = 0;
    const look = (): void => {
      frame = 0;
      for (const el of document.querySelectorAll([RISES, STARTS, SCORE, SECONDS].join())) {
        if (found.has(el)) continue;
        found.add(el);
        views.observe(el);
      }
    };
    look();
    // The next page, the offer bar and a part that turns with the sale's phase all arrive after this runs.
    const arrivals = new MutationObserver(() => {
      if (frame === 0) frame = requestAnimationFrame(look);
    });
    arrivals.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      arrivals.disconnect();
      views.disconnect();
    };
  }, []);
  return null;
}
