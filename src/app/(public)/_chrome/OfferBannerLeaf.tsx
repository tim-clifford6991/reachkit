"use client";
// The offer banner's drawing; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { clockParts, LEFT_SLOT, phaseAt, type Phase } from "@/lib/account/offer/launch";
import { ToField } from "./HeaderArm";
import { useSecond } from "./launch-leaf";

export type BannerWords = {
  label: string;
  /** `endsOn` is the tag without script; `price` the message, which a wide screen opens with `lead`. */
  sales: { phase: Phase; ends: number; endsOn: string; price: string }[];
  /** The tag, with `{left}` open for the time left. */
  left: string;
  lead: string;
  claim: string;
  standing: string;
  /** Never the header button's words, which stand right below. */
  act: string;
};

/** Pages a person opens to stop something carry no ask. */
const QUIET = ["/opt-out/", "/unsubscribe/", "/veto/", "/pause/"];
/** The whole bar is the link. The brand purple in both themes; `bg-primary` turns light blue in dark. */
const BAR =
  "group flex min-h-(--banner-h) w-full cursor-pointer items-center justify-center gap-2.5 bg-(--brand) px-4 py-1.5 text-base leading-snug text-white md:max-lg:text-[0.9375rem] focus-visible:-outline-offset-4 focus-visible:outline-white! lg:text-lg";

/** "7 days", then "5 hours" on the last day, then "20 minutes" in the last hour, never 0. */
function timeLeft(ends: number, second: number): string {
  const [days, hours, minutes] = clockParts(ends, second);
  const [value, unit] = days > 0 ? [days, "day"] : hours > 0 ? [hours, "hour"] : [Math.max(1, minutes), "minute"];
  return new Intl.NumberFormat("en", { style: "unit", unit, unitDisplay: "long" }).format(value);
}

export function OfferBannerLeaf(p: { builtAt: number; words: BannerWords }): React.JSX.Element | null {
  const path = usePathname() ?? "";
  const second = useSecond();
  if (QUIET.some((quiet) => path.startsWith(quiet))) return null;
  const { phase } = phaseAt(new Date(second === null ? p.builtAt : second * 1000));
  const w = p.words;
  const sale = w.sales.find((s) => s.phase === phase);
  return (
    // `data-banner` sets the height the page clears (`surface.css`). A paid first page and the sign-in after a payment (`data-paid`) draw none.
    <aside aria-label={w.label} data-nosnippet data-banner className="group-has-[[data-paid],[data-no-sale]]/shell:hidden">
      {sale === undefined ? (
        <ToField className={BAR}>
          <Line says={w.standing} act={w.act} />
        </ToField>
      ) : (
        <Link href={path === "/" ? "#offer" : "/pricing#offer"} prefetch={false} className={BAR}>
          <span className="shrink-0 rounded-full bg-white px-2 py-1 text-xs font-bold whitespace-nowrap text-(--brand) uppercase tabular-nums lg:text-sm">
            {second === null ? sale.endsOn : w.left.replace(LEFT_SLOT, timeLeft(sale.ends, second))}
          </span>
          <Line lead={w.lead} says={sale.price} act={w.claim} />
        </Link>
      )}
    </aside>
  );
}

/** One sentence: the message in bold, then what pressing the bar does, on its own line on a phone, which drops the lead. */
function Line(p: { lead?: string; says: string; act: string }): React.JSX.Element {
  return (
    <span className={p.lead === undefined ? "max-sm:text-center" : undefined}>
      <b>
        {p.lead === undefined ? null : <span className="max-md:hidden">{p.lead} </span>}
        {p.says}
      </b> <span className="inline-block whitespace-nowrap max-sm:block">
        {p.act}
        <ArrowRight aria-hidden size={18} strokeWidth={1.75} className="ms-1 inline transition-transform duration-200 motion-safe:group-hover:translate-x-[3px]" />
      </span>
    </span>
  );
}
