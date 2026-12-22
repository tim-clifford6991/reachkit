"use client";
// The offer card's live parts and the offer bar; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { usePathname } from "next/navigation";
import { Clock4 } from "lucide-react";
import { LAST_HOURS_MS } from "@/lib/config/constants";
import { move } from "@/ui/motion";
import { phaseAt, type Phase } from "@/lib/account/offer/launch";
import { ToField } from "../../../_chrome/HeaderArm";
import { Clock, useSecond, type ClockUnits } from "../../../_chrome/launch-leaf";
import { QUIET } from "../../../_chrome/OfferBannerLeaf";
import { CHECKOUT_QUERY_KEY, refusalIn, type CheckoutRefusal } from "../../../pricing/state";

/** Every Start in the page itself; the header's and the bar's own sit outside `main`. */
const ASKS = "main [data-ask]";
/** Where the public bar is never drawn: legal pages, sign-in, the quiet pages, and the two that pin their own. */
const NO_BAR = [...QUIET, "/terms", "/privacy", "/imprint", "/dpa", "/signin", "/scan/", "/first-page/"];
/** The error page takes the failed page's address, so the bar hides by its marker. */
const NOT_ON_ERROR = "[body:has([data-testid=public-error])_&]:hidden";

/** The clock's chips: large boxes on the card, small ones in the bar. */
const CARD_CHIP = "bg-base-200 rounded-box py-2 text-center text-xl font-bold max-sm:text-lg";
const BAR_CHIP = "bg-base-200";
/** On the report's dark bar the chips take the text's own colour, so they hold in both themes. */
const DARK_CHIP = "bg-current/15";

/** Start: busy while its checkout opens, at its label's width. */
export function StartButton(p: { label: string; className: string; submit: boolean }): React.JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button data-ask type={p.submit ? "submit" : "button"} className={`btn btn-primary btn-block relative ${p.className}`} disabled={pending} aria-busy={pending || undefined}>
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

/** One phase's bar: Start and its price, with a sale's struck price and clock. */
export type BarArm = { start: React.ReactNode; price: string; sale?: { ends: number; said: string; struck: string } };

/**
 * Drawn after the footer once the page has loaded, on every public page but `NO_BAR`; from `md` it adds the scan.
 * Hidden while a Start is on screen or a text field has focus; `pinned`, it is a phone's alone, dark, at every scroll position.
 */
export function OfferBar(p: {
  builtAt: number;
  arms: Record<Phase, BarArm>;
  words: { scan: string; interval: string; endsIn: string; units: ClockUnits; refused: Record<CheckoutRefusal, string> };
  /** A refusal's line is drawn in place of the price line, so it never makes the bar taller; `query` reads it from the address. */
  refused: CheckoutRefusal | null | "query" | undefined;
  pinned?: boolean;
}): React.JSX.Element | null {
  const path = usePathname() ?? "";
  const second = useSecond();
  const [at, setAt] = useState<{ body: HTMLElement; refused: CheckoutRefusal | null } | null>(null);
  const [shown, setShown] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const slid = useRef(false);

  useEffect(() => {
    // Read on each scroll rather than observed: a Start that hydration or a later step swaps in is counted too.
    let frame = 0;
    const check = (): void => {
      frame = 0;
      // The bar outlives a page, so the refusal is read from the address as it stands.
      const refused = p.refused === "query" ? refusalIn(new URLSearchParams(location.search).get(CHECKOUT_QUERY_KEY)) : (p.refused ?? null);
      const boxes = Array.from(document.querySelectorAll(ASKS), (el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
      // Once the first screen's own Start has scrolled away, or that whole screen where it holds none; a refusal shows at once, as the card's own line is further down.
      const first = boxes[0] === undefined ? Infinity : boxes[0].bottom + window.scrollY;
      const passed = refused !== null || window.scrollY >= Math.min(first, window.innerHeight);
      const onScreen = boxes.some((box) => box.bottom > 0 && box.top < window.innerHeight);
      // A phone's keyboard is up while a field has focus; the bar would sit on it.
      const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]") === true;
      setAt((was) => (was?.refused === refused ? was : { body: document.body, refused }));
      setShown((p.pinned === true || (passed && !onScreen)) && !typing);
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
  }, [p.refused, p.pinned, path]);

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
    // Once a visit, before the first paint that shows it; every later show is instant.
    if (shown && p.pinned !== true && !slid.current) {
      slid.current = true;
      move(el, { translate: ["0 100%", "0 0"] }, { duration: 600 });
    }
    const sized = new ResizeObserver(grow);
    sized.observe(el);
    return () => sized.disconnect();
  }, [at, shown, p.pinned]);

  const arm = p.arms[phaseAt(new Date(second === null ? p.builtAt : second * 1000)).phase];
  const sale = arm.sale;
  if (p.pinned !== true && NO_BAR.some((quiet) => path.startsWith(quiet))) return null;

  return (
    <>
      {/* The page reserves the bar's height from this marker, before any script runs; the bar then sets it to its own. */}
      <span data-offer-bar={p.pinned === true ? "phone" : "all"} hidden />
      {at !== null &&
        createPortal(
          // Not a landmark: the offer banner above the header is the page's one "Offer".
          <div
            ref={bar}
            data-nosnippet
            data-testid="offer-bar"
            className={`${p.pinned === true ? "bg-base-content text-base-100 md:hidden" : `bg-base-100 border-base-300 border-t ${NOT_ON_ERROR}`} fixed inset-x-0 bottom-0 z-20 px-4 pt-2 md:px-0 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${shown ? "" : "hidden"}`}
          >
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 md:flex-row md:items-center md:px-4">
              {at.refused ? (
                <p className={`min-w-0 text-center text-sm md:me-auto md:text-start ${p.pinned === true ? "font-semibold" : "text-error"}`}>{p.words.refused[at.refused]}</p>
              ) : (
                <p className={`flex flex-wrap items-center justify-center gap-x-2 text-sm md:me-auto md:text-base ${sale === undefined ? "max-md:hidden" : ""}`}>
                  {sale === undefined ? null : (
                    <>
                      <span className="sr-only">{sale.said}</span>
                      <s aria-hidden>{sale.struck}</s>
                    </>
                  )}
                  <b aria-hidden={sale !== undefined}>{arm.price}</b>
                  <span className="max-md:hidden">{p.words.interval}</span>
                  {sale === undefined ? null : (
                    <>
                      <span aria-hidden>{p.words.endsIn}</span>
                      <Clock ends={sale.ends} second={second} units={p.words.units} chip={p.pinned === true ? DARK_CHIP : BAR_CHIP} />
                    </>
                  )}
                </p>
              )}
              <ToField className="btn btn-soft btn-primary min-h-11 max-md:hidden">{p.words.scan}</ToField>
              {arm.start}
            </div>
          </div>,
          at.body
        )}
    </>
  );
}
