// The pricing card's "what you get": each item with what it costs elsewhere, the monthly total, how that is valued, and the
// founder's extras. Every figure is computed from `OFFER_VALUES`; no copy key types one, and no rate is printed.
import type React from "react";
import { OFFER_VALUES, USD_PER_EUR } from "@/lib/config/constants";
import { DAYS_SLOT, LEFT_SLOT, euros, offerSlots, phaseAt, type LaunchState } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { HOW_FACTS } from "@/app/(public)/_how/facts";
import { AGENCY_BENCHMARK } from "@/app/(public)/_how/specimen";
import { ByLaunch, ByPlaces, PlacesText } from "../../../_chrome/launch-leaf";

/** Pages are counted at one a week, never at the week's full plan. */
const WEEKS_A_MONTH = 4.345;
const V = OFFER_VALUES;
const fromUsd = (usd: number): number => Math.round(usd / USD_PER_EUR.rate);
const eur = (whole: number): string => euros(whole * 100);
const usd = (whole: number): string => `$${whole}`;
const pageEur = fromUsd(V.pages.usd);
const pagesEur = Math.round(pageEur * WEEKS_A_MONTH);

/** The value slots: the two monthly work values make the total; the one-off check and extras stay out of it. */
export const VALUE_SLOTS = Object.freeze({
  pageUsd: usd(V.pages.usd),
  pageValue: eur(pageEur),
  pagesValue: eur(pagesEur),
  marketers: String(V.pages.marketers),
  pageYear: String(V.pages.year),
  watchValue: eur(V.watch.eur),
  checkLow: usd(V.check.lowUsd),
  checkValue: eur(fromUsd(V.check.lowUsd)),
  hourUsd: usd(V.extras.hourUsd),
  extrasValue: eur(fromUsd(V.extras.hourUsd)),
  workTotal: eur(pagesEur + V.watch.eur),
});

const slots = () => ({ ...offerSlots(now()), ...VALUE_SLOTS, weekPages: HOW_FACTS.weekPages, rivals: HOW_FACTS.rivals });
const VALUE = "text-right font-semibold tabular-nums whitespace-nowrap";

/** The five rows in the copy's order; the mail and veto rows carry no value. */
const ROWS: readonly { line: CopyKey; value?: CopyKey }[] = [
  { line: "offer.stack.pages.line", value: "offer.stack.pages.value" },
  { line: "offer.stack.watch.line", value: "offer.stack.watch.value" },
  { line: "offer.stack.check.line", value: "offer.stack.check.value" },
  { line: "pricing.plan.mail" },
  { line: "offer.pricing.veto" },
];

type Source = { name: string; url: string };
// Keys named once, so the copy sweep never reads a key attribute as a written sentence.
const HOW = { pages: "offer.stack.how.pages", watch: "offer.stack.how.watch", check: "offer.stack.how.check", extras: "offer.stack.how.extras" } as const satisfies Record<string, CopyKey>;
const AHREFS: Source = { name: V.pages.name, url: V.pages.url };

/** A sentence whose source names are links: each named slot is filled with a marker, then split back out. */
function Linked(p: { k: CopyKey; links: Record<string, Source> }): React.JSX.Element {
  const mark = (name: string): string => `\u0000${name}\u0000`;
  const text = copy(p.k, { ...slots(), ...Object.fromEntries(Object.keys(p.links).map((name) => [name, mark(name)])) });
  return (
    <p>
      {text.split("\u0000").map((part, i) => {
        const source = i % 2 === 1 ? p.links[part] : undefined;
        return source === undefined ? (
          part
        ) : (
          <a key={i} href={source.url} className="link" target="_blank" rel="noopener">
            {source.name}
          </a>
        );
      })}
    </p>
  );
}

/** How the values are reached, closed under the total; the founder hour only while the extras are on the card. */
function HowValued(p: { served: LaunchState; taken?: number | null }): React.JSX.Element {
  return (
    <details className="collapse collapse-arrow border-base-300 border">
      <summary className="collapse-title min-h-6 font-semibold">{copy("offer.stack.how")}</summary>
      <div className="collapse-content text-base-content/70 flex flex-col gap-2 text-sm">
        <p>{copy("offer.stack.how.basis")}</p>
        <Linked k={HOW.pages} links={{ ahrefs: AHREFS }} />
        <Linked k={HOW.watch} links={{ otterly: V.watch }} />
        <Linked k={HOW.check} links={{ webfx: V.check }} />
        {phaseAt(now()).phase === "launch" ? (
          <ByLaunch
            served={p.served}
            launch={<ByPlaces served={p.taken} open={<Linked k={HOW.extras} links={{ ahrefs: { name: V.extras.name, url: AGENCY_BENCHMARK.url } }} />} gone={null} />}
            after={null}
          />
        ) : null}
      </div>
    </details>
  );
}

/** The stack as one daisyUI list, the monthly total at the arm's price, and how it is valued. */
export function Stack(p: { served: LaunchState; taken?: number | null }): React.JSX.Element {
  const total = (price: string): string => copy("offer.stack.total", { ...slots(), price });
  return (
    <div className="flex flex-col gap-4">
      {/* Header and rows sit inside the extras box's padding, so every value shares one right edge. */}
      <div className="flex items-end gap-2 px-4">
        <h3 className="text-lg font-semibold">{copy("offer.stack.title")}</h3>
        <span className="text-base-content/70 ms-auto self-end text-xs">{copy("offer.stack.costs")}</span>
      </div>
      <ul className="list">
        {ROWS.map((row) => (
          <li key={row.line} className="list-row px-4">
            <span className="list-col-grow min-w-0">{copy(row.line, slots())}</span>
            {row.value === undefined ? null : <span className={VALUE}>{copy(row.value, slots())}</span>}
          </li>
        ))}
      </ul>
      {/* One sentence, never a sum under the value column: that column mixes monthly and one-off values. */}
      <div className="divider my-0" />
      <p className="text-xl font-bold text-balance">
        <ByLaunch served={p.served} launch={total(offerSlots(now()).price)} after={total(offerSlots(now()).listPrice)} />
      </p>
      <HowValued served={p.served} taken={p.taken} />
    </div>
  );
}

/** The founder's extras as one line with its value while a place is left, or one quiet line once all are taken. */
export function Extras(p: { taken?: number | null }): React.JSX.Element {
  return (
    <ByPlaces
      served={p.taken}
      gone={<p className="text-sm">{copy("offer.extras.gone", slots())}</p>}
      open={
        <div className="rounded-box bg-base-200 flex flex-col gap-3 p-4">
          <div className="flex items-start gap-4">
            <p className="min-w-0 flex-1">{copy("offer.extras.line", slots())}</p>
            <span className={VALUE}>{copy("offer.extras.value", slots())}</span>
          </div>
          <PlacesText served={p.taken} words={{ first: null, left: copy("offer.extras.left", { ...slots(), left: LEFT_SLOT }) }} className="badge badge-soft badge-primary h-auto min-h-6 self-start" />
        </div>
      }
    />
  );
}

/** The save heading's three arms, for the browser leaf to pick with the reader's own day count. */
export const saveWords = (): { before: string; count: string; last: string } => ({
  before: copy("offer.card.save.title", slots()),
  count: copy("offer.card.save.days.title", { ...slots(), days: DAYS_SLOT }),
  last: copy("offer.card.save.last.title", slots()),
});
