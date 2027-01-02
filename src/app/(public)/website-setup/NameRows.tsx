// Names to choose from, each a whole row with what it costs this year and later, so a dearer later year is never missed.
"use client";

import type React from "react";
import { useId } from "react";
import { fill, type Words } from "@/lib/presentation/copy/fill";
import type { NameChoice } from "@/lib/site-start";

/** What holds the focus stops clear of the bar at the foot. */
export const CLEAR = "scroll-mb-56";

export function NameRows(p: { names: readonly NameChoice[]; label: string; chosen: string | null; onChoose: (name: string) => void; words: Words<"site.name.price" | "site.name.price.two"> }): React.JSX.Element {
  const group = useId();
  const price = ({ first, later }: NameChoice): string => (first === later ? fill(p.words["site.name.price"], { price: `€${first}` }) : fill(p.words["site.name.price.two"], { first: `€${first}`, later: `€${later}` }));
  return (
    <div className="flex min-w-0 flex-col gap-2" role="radiogroup" aria-label={p.label}>
      {p.names.map((each) => (
        <label key={each.name} className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-field border px-4 py-3 ${CLEAR} ${p.chosen === each.name ? "border-primary bg-primary/5" : "border-base-300"}`}>
          <input type="radio" name={group} value={each.name} checked={p.chosen === each.name} onChange={() => p.onChoose(each.name)} className={`radio radio-primary radio-sm shrink-0 ${CLEAR}`} />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span className="min-w-0 font-semibold wrap-anywhere">{each.name}</span>
            <span className="text-sm">{price(each)}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
