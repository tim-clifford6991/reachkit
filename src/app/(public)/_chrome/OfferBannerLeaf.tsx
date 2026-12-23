"use client";
// The offer banner's drawing; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { phaseAt, type Phase } from "@/lib/account/offer/launch";
import { LAST_HOURS_MS } from "@/lib/config/constants";
import { ToField } from "./HeaderArm";
import { Clock, PlacesText, useSecond, type ClockUnits } from "./launch-leaf";

type SaleWords = { phase: Phase; ends: number; name: string; price: string; timer: string };
export type BannerWords = {
  label: string;
  sales: SaleWords[];
  struck: string;
  standard: string;
  interval: string;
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
const LINK = "link inline-flex min-h-11 items-center font-bold text-white focus-visible:outline-white!";
const CHIP = "max-md:px-1 max-md:text-sm lg:px-2 lg:py-1 lg:text-lg";

export function OfferBannerLeaf(p: { builtAt: number; words: BannerWords }): React.JSX.Element | null {
  const path = usePathname() ?? "";
  const second = useSecond();
  if (QUIET.some((quiet) => path.startsWith(quiet))) return null;
  const at = second === null ? p.builtAt : second * 1000;
  const { phase } = phaseAt(new Date(at));
  const w = p.words;
  const sale = w.sales.find((s) => s.phase === phase);
  return (
    // `data-banner` sets the height the page clears (`surface.css`). A paid first page (`data-paid`) draws none.
    <aside aria-label={w.label} data-nosnippet data-banner={sale === undefined ? "standing" : "sale"} className={`${BAND} flex min-h-(--banner-h) items-center text-sm group-has-[[data-paid]]/shell:hidden`}>
      <div className={`mx-auto flex w-full max-w-6xl items-center justify-center px-2 sm:px-4 ${sale === undefined ? "gap-3.5" : "gap-1.5 min-[390px]:gap-2 md:gap-4"}`}>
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

/** One sale: its name (or "Last hours.") over the places left, the price pill, the clock, and the way to the offer; a phone drops the first. */
function Sale(p: { sale: SaleWords; at: number; second: number | null; words: BannerWords; see: boolean }): React.JSX.Element {
  const { sale, words: w } = p;
  const last = sale.ends - p.at <= LAST_HOURS_MS;
  return (
    <>
      <div className="hidden min-w-0 flex-1 flex-col md:flex">
        <b className="lg:text-lg lg:leading-6">{last ? [w.last, w.never].join(" ") : sale.name}</b>
        {/* The line's room is kept, so the count arriving moves nothing. */}
        <span className="min-h-5">
          <PlacesText left={w.places.left} all={w.places.all} className="block" />
        </span>
      </div>
      {/* White in both themes, so `error` keeps its light value on it (`tailwind.css`). */}
      <p data-on-white className="flex items-baseline gap-1 rounded-full bg-white px-2 min-[390px]:gap-1.5 min-[390px]:px-2.5 py-0.5 whitespace-nowrap text-(--brand) lg:gap-2 lg:px-5">
        <span className="sr-only">{w.standard} </span>
        <s aria-hidden className="text-sm font-semibold text-error lg:text-[1.375rem]">
          {w.struck}
        </s>
        <b className="text-2xl font-extrabold lg:text-[2.125rem] lg:leading-11">{sale.price} </b>
        <span className="text-xs font-semibold max-[359px]:sr-only lg:text-sm">{w.interval}</span>
      </p>
      <div className="flex items-center gap-2 font-semibold">
        {/* Without script the clock cannot run, so the end date is shown instead. */}
        <span aria-hidden className="hidden lg:inline noscript:hidden">
          {w.endsIn}
        </span>
        <span role="timer" className="sr-only noscript:not-sr-only">
          {sale.timer}
        </span>
        <span className="contents noscript:hidden">
          <Clock ends={sale.ends} second={p.second} units={w.units} chip={`${CHIP} ${last ? "bg-white text-(--brand)" : "bg-black/20"}`} className="inline-flex gap-1 max-md:[&>:last-child]:hidden" />
        </span>
      </div>
      {p.see ? (
        <Link href="/pricing" prefetch={false} className="btn min-h-11 border-white bg-transparent px-2 text-white min-[390px]:px-2.5 focus-visible:outline-white! md:px-4">
          <span className="md:hidden">{w.seeShort}</span>
          <span className="hidden md:inline">{w.see}</span>
        </Link>
      ) : null}
    </>
  );
}
