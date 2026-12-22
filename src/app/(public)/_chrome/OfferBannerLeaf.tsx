"use client";
// The offer banner's drawing; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { phaseAt, type Phase } from "@/lib/account/offer/launch";
import { LAST_HOURS_MS } from "@/lib/config/constants";
import { ToField } from "./HeaderArm";
import { Clock, PlacesText, useSecond, type ClockUnits } from "./launch-leaf";

type SaleWords = { phase: Phase; ends: number; name: string; price: string; lastPrice: string; timer: string };
export type BannerWords = {
  label: string;
  sales: SaleWords[];
  struck: string;
  standard: string;
  last: string;
  never: string;
  endsIn: string;
  see: string;
  seeShort: string;
  standing: string;
  scan: string;
  units: ClockUnits;
  /** The founder places left, with `{left}` open, and the line at the full count. */
  places: { left: string; all: string };
};

/** Pages a person opens to stop something carry no ask. */
export const QUIET = ["/opt-out/", "/unsubscribe/", "/veto/", "/pause/"];
/** The brand purple in both themes, as on the boards; `bg-primary` turns light blue in dark. */
const BAND = "bg-(--brand) text-white";
/** A 44px target on a 36px row: the hit area reaches into the banner's padding. */
const LINK = "link relative inline-flex min-h-9 items-center font-bold text-white focus-visible:outline-white! after:absolute after:inset-x-0 after:-inset-y-1";

export function OfferBannerLeaf(p: { builtAt: number; words: BannerWords }): React.JSX.Element | null {
  const path = usePathname() ?? "";
  const second = useSecond();
  if (QUIET.some((quiet) => path.startsWith(quiet))) return null;
  const at = second === null ? p.builtAt : second * 1000;
  const { phase } = phaseAt(new Date(at));
  const w = p.words;
  const sale = w.sales.find((s) => s.phase === phase);
  return (
    // First in the shell's column, above the sticky header; it scrolls away. A paid first page (`data-paid`) draws none.
    <aside aria-label={w.label} data-nosnippet className={`${BAND} px-3 py-1 text-sm group-has-[[data-paid]]/shell:hidden`}>
      <div className="flex min-h-9 flex-wrap items-center justify-center gap-x-3.5 gap-y-0.5 text-center">
        {sale === undefined ? (
          <>
            <span>{w.standing}</span>
            <ToField className={LINK}>{w.scan}</ToField>
          </>
        ) : (
          <Sale sale={sale} at={at} second={second} words={w} see={path !== "/pricing"} />
        )}
      </div>
    </aside>
  );
}

/** One sale: its name (or "Last hours."), the struck standard price, its price, the clock, and the way to the offer. */
function Sale(p: { sale: SaleWords; at: number; second: number | null; words: BannerWords; see: boolean }): React.JSX.Element {
  const { sale, words: w } = p;
  const last = sale.ends - p.at <= LAST_HOURS_MS;
  return (
    <>
      {/* A phone draws the short form, and below 390 the price takes its own line, so a late bold face never rewraps it. */}
      <span className="max-[389px]:basis-full">
        <span className="hidden sm:inline">{last ? w.last : sale.name} </span>
        <span className="sr-only">{w.standard} </span>
        <s aria-hidden>{w.struck}</s> <b>{last ? sale.lastPrice : sale.price}</b>
        {last ? <span className="hidden sm:inline"> {w.never}</span> : null}
      </span>
      <span className="inline-flex items-center gap-1.5 font-semibold">
        {/* Without script the clock cannot run, so the end date is shown instead. */}
        <span aria-hidden className="hidden sm:inline noscript:hidden">
          {w.endsIn}
        </span>
        <span role="timer" className="sr-only noscript:not-sr-only">
          {sale.timer}
        </span>
        <span className="contents noscript:hidden">
          <Clock ends={sale.ends} second={p.second} units={w.units} chip={last ? "bg-white text-(--brand)" : "bg-black/20"} />
        </span>
      </span>
      {/* From `sm` only: on a phone it would be a second row, pushing the page's first screen down when the count arrives. */}
      <PlacesText left={w.places.left} all={w.places.all} className="hidden font-semibold sm:inline" />
      {p.see ? (
        <Link href="/pricing" prefetch={false} className={LINK}>
          <span className="sm:hidden">{w.seeShort}</span>
          <span className="hidden sm:inline">{w.see}</span>
        </Link>
      ) : null}
    </>
  );
}
