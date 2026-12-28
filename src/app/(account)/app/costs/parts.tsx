// The cost page's shared pieces: how a figure and a day are written, and its tables' frame.
import type React from "react";
import { copy } from "@/lib/presentation/copy";

/** A column head names its column. */
const COL = "col";

export const TWO_PLACES = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Never "-0", which a loss under half a per cent would read as. */
export const WHOLE = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0, signDisplay: "negative" });
export const LONG_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export const SHORT_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const DATED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const TICK_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
export const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });

/** A UTC day (`YYYY-MM-DD`) or month (`YYYY-MM-01`) as the format writes it. */
export function dayIn(format: Intl.DateTimeFormat, day: string): string {
  return format.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
}

/** A euro figure as the constants hold it: whole where it is whole. */
export function euros(value: number): string {
  return Number.isInteger(value) ? String(value) : TWO_PLACES.format(value);
}

export function cents(value: number): string {
  return copy("overview.costs.cents", { cents: TWO_PLACES.format(value) });
}

export function eur(value: number): string {
  return copy("overview.costs.eur", { eur: TWO_PLACES.format(value) });
}

export function Head(p: { cols: readonly string[] }): React.JSX.Element {
  return (
    <thead className="text-base-content/70">
      <tr>
        {p.cols.map((label) => (
          <th key={label} scope={COL}>
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** Card padding as the board draws it: 16px a side on a phone. */
export const CARD_BODY = "card-body min-w-0 p-5 max-sm:px-4";

export const TABLE = "table table-sm";

/** A table wider than its card, or a `long` one taller than a screen's share, scrolls inside its own box, never the page. It
 * scrolls, so it is reachable from a keyboard: a named region and a tab stop, named by its card's head. */
export function Scroll(p: { label: string; long?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className={`min-w-0 overflow-auto ${p.long === true ? "max-h-96" : ""}`} tabIndex={0} role="region" aria-label={p.label}>
      {p.children}
    </div>
  );
}

export const NUM = "tabular-nums";

/** A stacked row's cell a phone drops: important, so the stack's `block` does not bring it back. */
export const STACKED_OFF = "max-sm:hidden!";

/** Below 640px a table is stacked rows, its heads dropped. */
export const STACKED =
  "max-sm:block max-sm:[&_thead]:hidden max-sm:[&_tbody]:block max-sm:[&_tr]:block max-sm:[&_tr]:px-0 max-sm:[&_tr]:border-b max-sm:[&_tr]:border-base-300 max-sm:[&_tr]:py-2.5 max-sm:[&_td]:border-0 max-sm:[&_td]:block max-sm:[&_td]:px-0 max-sm:[&_td]:py-0.5";
