"use client";
// The phone offer bar at the foot of Pricing and the report; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { Clock } from "lucide-react";
import { armOf, DAYS_SLOT, type LaunchState } from "@/lib/account/offer/launch";
import { useLaunch } from "../../../_chrome/launch-leaf";
import type { LaunchWords } from "../../../_chrome/offer-sentence";
import { CHECKOUT_QUERY_KEY, refusalIn, type CheckoutRefusal } from "../../../pricing/state";

/** The page's solid buttons: the bar is one too, so it never shows while one is on screen. */
const SOLID = "main .btn-primary:not(.btn-soft, .btn-outline, .btn-ghost, .btn-link)";

/** The bar's Start: busy while its checkout opens, at its label's width. */
export function BarStart(p: { label: string }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary btn-block relative min-h-11" disabled={pending} aria-busy={pending || undefined}>
      {/* Transparent, not invisible: the label stays the button's name while it is busy. */}
      <span className={pending ? "opacity-0" : undefined}>{p.label}</span>
      {pending && <span aria-hidden className="loading loading-spinner loading-xs absolute" />}
    </button>
  );
}

/**
 * Drawn after the footer once the page has loaded, below `md`; `start` is the card's own action in a second form,
 * labelled with the price of the arm the browser's clock decides.
 */
export function OfferBar(p: {
  served: LaunchState;
  words: LaunchWords & { refused: Record<CheckoutRefusal, string> };
  /** A refusal's line is drawn in place of the offer line, so it never makes the bar taller; `query` reads it from the address. */
  refused: CheckoutRefusal | null | "query" | undefined;
  start: { launch: React.ReactNode; after: React.ReactNode };
}): React.JSX.Element {
  const launch = useLaunch(p.served);
  const [at, setAt] = useState<{ body: HTMLElement; refused: CheckoutRefusal | null } | null>(null);
  const [shown, setShown] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refused = p.refused === "query" ? refusalIn(new URLSearchParams(location.search).get(CHECKOUT_QUERY_KEY)) : (p.refused ?? null);
    // Read on each scroll rather than observed: a solid button that hydration or a later step swaps in is counted too.
    let frame = 0;
    const check = (): void => {
      frame = 0;
      const boxes = Array.from(document.querySelectorAll(SOLID), (el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
      // Once the page's own action has scrolled away above or the offer card's top is in view, and while no solid button is on screen.
      const passed = boxes.some((box) => box.bottom <= 0);
      const card = document.querySelector("[data-offer-card]")?.getBoundingClientRect();
      const reached = card !== undefined && card.top < window.innerHeight;
      const onScreen = boxes.some((box) => box.bottom > 0 && box.top < window.innerHeight);
      setAt((was) => was ?? { body: document.body, refused });
      setShown((passed || reached) && !onScreen);
    };
    const soon = (): void => {
      if (frame === 0) frame = requestAnimationFrame(check);
    };
    soon();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, [p.refused]);

  // The page's foot reserve is the tallest the bar has been, so it never covers the footer or a focused link.
  // Measured before paint as the bar shows, since the observer reports a frame after the bar already covers the foot.
  useLayoutEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const root = document.documentElement;
    const grow = (): void => {
      const was = Number.parseFloat(root.style.getPropertyValue("--offer-bar-h")) || 0;
      if (el.offsetHeight > was) root.style.setProperty("--offer-bar-h", `${el.offsetHeight}px`);
    };
    grow();
    const sized = new ResizeObserver(grow);
    sized.observe(el);
    return () => sized.disconnect();
  }, [at, shown]);

  // Drawn only once mounted, so the browser's clock decides: from the end no launch words are drawn.
  const arm = armOf(launch);
  const urgent = arm === "count" || arm === "last";
  // From the end the bar holds Start alone.
  const line = arm === "after" ? null : p.words[arm].replace(DAYS_SLOT, String(launch.days));

  return (
    <>
      {/* The page reserves the bar's height from this marker, before any script runs; the bar then sets it to its own. */}
      <span data-offer-bar hidden />
      {at !== null &&
        createPortal(
          // Not a landmark: the offer line above the header is the page's one "Offer".
          <div
            ref={bar}
            data-nosnippet
            data-testid="offer-bar"
            className={`bg-base-100 border-base-300 fixed inset-x-0 bottom-0 z-20 flex-col items-stretch gap-2 border-t px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden ${shown ? "flex" : "hidden"}`}
          >
            {at.refused ? (
              <p className="text-error min-w-0 text-center text-sm">{p.words.refused[at.refused]}</p>
            ) : line === null ? null : (
              <p className={`flex min-w-0 items-center justify-center gap-1.5 text-center text-sm ${urgent ? "font-semibold" : ""}`}>
                {urgent && <Clock size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />}
                {line}
              </p>
            )}
            {arm === "after" ? p.start.after : p.start.launch}
          </div>,
          at.body
        )}
    </>
  );
}
