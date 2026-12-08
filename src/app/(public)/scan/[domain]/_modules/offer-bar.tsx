"use client";
// The offer card's live parts and the phone offer bar; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { Clock4 } from "lucide-react";
import { LAST_HOURS_MS, phaseAt, type Phase } from "@/lib/account/offer/launch";
import { Clock, useSecond, type ClockUnits } from "../../../_chrome/launch-leaf";
import { CHECKOUT_QUERY_KEY, refusalIn, type CheckoutRefusal } from "../../../pricing/state";

/** The page's solid buttons: the bar is one too, so it never shows while one is on screen. */
const SOLID = "main .btn-primary:not(.btn-soft, .btn-outline, .btn-ghost, .btn-link)";

/** The clock's chips: large boxes on the card, small ones in the bar. */
const CARD_CHIP = "bg-base-200 rounded-box py-2 text-center text-xl font-bold";
const BAR_CHIP = "bg-base-200";
/** On the report's dark bar the chips take the text's own colour, so they hold in both themes. */
const DARK_CHIP = "bg-current/15";

/** Start: busy while its checkout opens, at its label's width. */
export function StartButton(p: { label: string; className: string; submit: boolean }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button type={p.submit ? "submit" : "button"} className={`btn btn-primary btn-block relative ${p.className}`} disabled={pending} aria-busy={pending || undefined}>
      {/* Transparent, not invisible: the label stays the button's name while it is busy. */}
      <span className={pending ? "opacity-0" : undefined}>{p.label}</span>
      {pending && <span aria-hidden className="loading loading-spinner loading-xs absolute" />}
    </button>
  );
}

/** The card's deadline line and its clock; the last hours say so. Dashes until mounted, the end date without script. */
export function Deadline(p: { builtAt: number; ends: number; words: { ends: string; last: string; timer: string; units: ClockUnits }; chip?: string }): React.JSX.Element {
  const second = useSecond();
  const last = p.ends - (second === null ? p.builtAt : second * 1000) <= LAST_HOURS_MS;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 font-semibold">
        <Clock4 size={16} strokeWidth={1.75} aria-hidden className={last ? "text-warning" : undefined} />
        {last ? p.words.last : p.words.ends}
      </p>
      <span role="timer" className="sr-only noscript:not-sr-only">
        {p.words.timer}
      </span>
      <span className="noscript:hidden">
        <Clock ends={p.ends} second={second} units={p.words.units} chip={p.chip ?? CARD_CHIP} className="grid grid-cols-4 gap-2" />
      </span>
    </div>
  );
}

/** One phase's bar: a sale's struck price, price and clock, or Start alone. */
export type BarArm = { start: React.ReactNode; sale?: { ends: number; said: string; struck: string; price: string } };

/**
 * Drawn after the footer once the page has loaded, below `md`; each arm's Start is the card's own action in a second form.
 * Hidden while a solid button is on screen or a text field has focus; `pinned`, it shows at every scroll position, dark.
 */
export function OfferBar(p: {
  builtAt: number;
  arms: Record<Phase, BarArm>;
  words: { endsIn: string; units: ClockUnits; refused: Record<CheckoutRefusal, string> };
  /** A refusal's line is drawn in place of the price line, so it never makes the bar taller; `query` reads it from the address. */
  refused: CheckoutRefusal | null | "query" | undefined;
  pinned?: boolean;
}): React.JSX.Element {
  const second = useSecond();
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
      const onScreen = p.pinned !== true && boxes.some((box) => box.bottom > 0 && box.top < window.innerHeight);
      // A phone's keyboard is up while a field has focus; the bar would sit on it.
      const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]") === true;
      setAt((was) => was ?? { body: document.body, refused });
      setShown((p.pinned === true || passed || reached) && !onScreen && !typing);
    };
    const soon = (): void => {
      if (frame === 0) frame = requestAnimationFrame(check);
    };
    soon();
    const events = ["scroll", "resize", "focusin", "focusout"] as const;
    for (const event of events) window.addEventListener(event, soon, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      for (const event of events) window.removeEventListener(event, soon);
    };
  }, [p.refused, p.pinned]);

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

  const arm = p.arms[phaseAt(new Date(second === null ? p.builtAt : second * 1000)).phase];
  const sale = arm.sale;

  return (
    <>
      {/* The page reserves the bar's height from this marker, before any script runs; the bar then sets it to its own. */}
      <span data-offer-bar hidden />
      {at !== null &&
        createPortal(
          // Not a landmark: the offer banner above the header is the page's one "Offer".
          <div
            ref={bar}
            data-nosnippet
            data-testid="offer-bar"
            className={`${p.pinned === true ? "bg-base-content text-base-100" : "bg-base-100 border-base-300 border-t"} fixed inset-x-0 bottom-0 z-20 flex-col items-stretch gap-2 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden ${shown ? "flex" : "hidden"}`}
          >
            {at.refused ? (
              <p className={`min-w-0 text-center text-sm ${p.pinned === true ? "font-semibold" : "text-error"}`}>{p.words.refused[at.refused]}</p>
            ) : sale === undefined ? null : (
              <p className="flex flex-wrap items-center justify-center gap-x-2 text-sm">
                <span className="sr-only">{sale.said}</span>
                <s aria-hidden>{sale.struck}</s>
                <b aria-hidden>{sale.price}</b>
                <span aria-hidden>{p.words.endsIn}</span>
                <Clock ends={sale.ends} second={second} units={p.words.units} chip={p.pinned === true ? DARK_CHIP : BAR_CHIP} />
              </p>
            )}
            {arm.start}
          </div>,
          at.body
        )}
    </>
  );
}
