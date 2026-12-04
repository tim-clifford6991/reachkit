"use client";
// The offer line's drawing; it holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import Link from "next/link";
import { Clock } from "lucide-react";
import { armOf, DAYS_SLOT, type LaunchState } from "@/lib/account/offer/launch";
import { useLaunch } from "./launch-leaf";
import type { LaunchWords } from "./offer-sentence";

export type OfferWords = { label: string; pitch: readonly string[]; see: string | null };

const SEP = " · ";
/** The tallest line's height at each width, so the browser's correction changes words and never the box. */
const HELD = "min-h-19 sm:min-h-15 lg:min-h-10";

/** The server's arm until the browser's clock decides once; from the end no line is drawn. */
export function OfferLineLeaf(p: { served: LaunchState; said: LaunchWords & { beforeTail: string }; words: OfferWords }): React.JSX.Element | null {
  const launch = useLaunch(p.served);
  const arm = armOf(launch);
  // Never an empty "Offer" region.
  if (arm === "after") return null;
  const w = p.words;
  return (
    // First in the shell's column, above the header; it scrolls away.
    <aside aria-label={w.label} data-nosnippet className={`bg-base-200 text-base-content order-first grid content-center px-4 py-2 text-center text-sm ${HELD}`}>
      <div>
        {w.pitch.map((part) => (
          <span key={part} className="hidden sm:inline">
            {part}
            {SEP}
          </span>
        ))}
        {arm === "before" ? (
          <span>
            {p.said.before}
            {/* The list-price sentence is the first to go on a phone. */}
            <span className="hidden sm:inline"> {p.said.beforeTail}</span>
          </span>
        ) : (
          <span className="font-semibold">
            <Clock size={16} strokeWidth={1.75} aria-hidden className="mr-1 inline align-text-bottom" />
            {p.said[arm].replace(DAYS_SLOT, String(launch.days))}
          </span>
        )}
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
