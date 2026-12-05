"use client";
// The offer line's drawing; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import Link from "next/link";
import { Clock } from "lucide-react";
import { armOf, DAYS_SLOT, type LaunchState } from "@/lib/account/offer/launch";
import { useLaunch } from "./launch-leaf";
import type { LaunchWords } from "./offer-sentence";

export type OfferWords = { label: string; see: string | null };

const SEP = " · ";
/** The tallest arm's height at each width (three lines at 320, two from 360, one from `md`), so the browser's correction changes words and never the box. */
const HELD = "min-h-19 min-[360px]:min-h-14 md:min-h-9";

/** The server's arm until the browser's clock decides once; from the end no line is drawn. */
export function OfferLineLeaf(p: { served: LaunchState; said: LaunchWords; words: OfferWords }): React.JSX.Element | null {
  const launch = useLaunch(p.served);
  const arm = armOf(launch);
  // Never an empty "Offer" region.
  if (arm === "after") return null;
  const w = p.words;
  return (
    // First in the shell's column, above the header; it scrolls away.
    <aside aria-label={w.label} data-nosnippet className={`bg-base-200 text-base-content order-first grid content-center px-4 py-2 text-center text-sm ${HELD}`}>
      <div>
        <span className={arm === "before" ? undefined : "font-semibold"}>
          {arm === "before" ? null : <Clock size={16} strokeWidth={1.75} aria-hidden className="mr-1 inline align-text-bottom" />}
          {p.said[arm].replace(DAYS_SLOT, String(launch.days))}
        </span>
        {w.see !== null && (
          <>
            {SEP}
            <Link href="/pricing" prefetch={false} className="link link-primary inline-flex min-h-6 items-center">
              {w.see}
            </Link>
          </>
        )}
      </div>
    </aside>
  );
}
