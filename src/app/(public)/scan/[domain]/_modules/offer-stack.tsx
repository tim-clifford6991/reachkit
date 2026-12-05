// The pricing card's "what you get": each item with what it costs elsewhere, the monthly total, the founder's extras,
// and the sources those values come from. Every figure is computed from `OFFER_VALUES`; no copy key types one.
import type React from "react";
import { Check } from "lucide-react";
import { OFFER_VALUES, USD_PER_EUR, VETO } from "@/lib/config/constants";
import { DAYS_SLOT, LAUNCH_SLOTS, LEFT_SLOT, euros, type LaunchState } from "@/lib/account/offer/launch";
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
  watchReadOn: new Date(`${V.watch.readOn}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
  checkLow: usd(V.check.lowUsd),
  checkHigh: usd(V.check.highUsd),
  checkValue: eur(fromUsd(V.check.lowUsd)),
  businesses: String(V.check.businesses),
  hourUsd: usd(V.extras.hourUsd),
  extrasValue: eur(fromUsd(V.extras.hourUsd)),
  providers: String(AGENCY_BENCHMARK.providers),
  agencyYear: String(AGENCY_BENCHMARK.year),
  workTotal: eur(pagesEur + V.watch.eur),
  usdPerEur: String(USD_PER_EUR.rate),
});

const SLOTS = { ...LAUNCH_SLOTS, ...VALUE_SLOTS, weekPages: HOW_FACTS.weekPages, rivals: HOW_FACTS.rivals };
const VALUE = "text-right font-semibold tabular-nums whitespace-nowrap";
const MUTED = "text-base-content/70 text-sm";

type Item = { title: CopyKey; problem: CopyKey; line: CopyKey; value?: CopyKey };
const item = (prefix: string, valued: boolean): Item => ({
  title: `${prefix}.title` as CopyKey,
  problem: `${prefix}.problem` as CopyKey,
  line: `${prefix}.line` as CopyKey,
  value: valued ? (`${prefix}.value` as CopyKey) : undefined,
});
const STACK = (["pages", "watch", "check"] as const).map((name) => item(`offer.stack.${name}`, true));
const EXTRAS = (["call", "video", "checkins", "email"] as const).map((name) => item(`offer.extras.${name}`, false));

/** One daisyUI list: each item's title, the problem it answers and its line, with its value at the right where it has one. */
function Items(p: { items: readonly Item[] }): React.JSX.Element {
  return (
    <ul className="list">
      {p.items.map((row) => (
        <li key={row.title} className="list-row px-0">
          <div className="list-col-grow flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold">{copy(row.title)}</span>
            <span className={MUTED}>{copy(row.problem)}</span>
            <span className="text-sm">{copy(row.line, SLOTS)}</span>
          </div>
          {row.value === undefined ? null : <span className={VALUE}>{copy(row.value, SLOTS)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The stack, what else every buyer gets, and the monthly total at the arm's price. */
export function Stack(p: { served: LaunchState }): React.JSX.Element {
  const total = (price: string): string => copy("offer.stack.total", { ...SLOTS, price });
  const more = [copy("pricing.plan.mail"), copy("offer.pricing.veto", { hours: String(VETO.defaultHours) }), copy("offer.before.export")];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <h3 className="text-lg font-semibold">{copy("offer.stack.title")}</h3>
        <span className="text-base-content/70 ms-auto self-end text-xs">{copy("offer.stack.costs")}</span>
      </div>
      <Items items={STACK} />
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">{copy("offer.stack.more.title")}</h4>
        <ul className="flex flex-col gap-1.5 text-sm">
          {more.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check size={16} strokeWidth={1.75} className="text-success mt-0.5 shrink-0" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
      </div>
      {/* One sentence, never a sum under the value column: that column mixes monthly and one-off values. */}
      <div className="divider my-0" />
      <p className="text-xl font-bold text-balance">
        <ByLaunch served={p.served} launch={total(LAUNCH_SLOTS.price)} after={total(LAUNCH_SLOTS.listPrice)} />
      </p>
    </div>
  );
}

/** The founder's extras while a place is left, or one quiet line once all are taken; `taken` is the server's count where it read one. */
export function Extras(p: { taken?: number | null }): React.JSX.Element {
  const words = { first: copy("offer.extras.first", SLOTS), left: copy("offer.extras.left", { ...SLOTS, left: LEFT_SLOT }) };
  return (
    <ByPlaces
      served={p.taken}
      gone={<p className="text-sm">{copy("offer.extras.gone", SLOTS)}</p>}
      open={
        <div className="rounded-box bg-base-200 flex flex-col gap-3 p-4">
          <div className="flex items-baseline gap-2">
            <h3 className="text-lg font-semibold">{copy("offer.extras.title")}</h3>
            <span className={`ms-auto ${VALUE}`}>{copy("offer.extras.value", SLOTS)}</span>
          </div>
          <PlacesText served={p.taken} words={words} className="badge badge-soft badge-primary h-auto min-h-6 self-start" />
          <p className={MUTED}>{copy("offer.extras.why", SLOTS)}</p>
          <Items items={EXTRAS} />
        </div>
      }
    />
  );
}

/** The places left, under Start from 5 taken until the last; nothing otherwise. */
export function StartLeft(p: { taken?: number | null }): React.JSX.Element {
  return <PlacesText served={p.taken} words={{ first: null, left: copy("offer.start.left", { ...SLOTS, left: LEFT_SLOT }) }} className="text-center text-sm font-semibold" />;
}

/** The sources, open and after Start; the extras' own goes with the extras at the end. */
export function Sources(p: { served: LaunchState }): React.JSX.Element {
  const source = (key: CopyKey, url: string): React.JSX.Element => (
    <a key={key} href={url} className="link link-hover min-h-6" target="_blank" rel="noopener">
      {copy(key, SLOTS)}
    </a>
  );
  return (
    <div className="border-base-300 text-base-content/70 flex flex-col gap-1 border-t pt-4 text-xs">
      {source("offer.stack.source.pages", V.pages.url)}
      {source("offer.stack.source.watch", V.watch.url)}
      {source("offer.stack.source.check", V.check.url)}
      <ByLaunch served={p.served} launch={source("offer.stack.source.extras", AGENCY_BENCHMARK.url)} after={null} />
      <p>{copy("offer.stack.source.rate", SLOTS)}</p>
    </div>
  );
}

/** The save heading's three arms, for the browser leaf to pick with the reader's own day count. */
export const saveWords = (): { before: string; count: string; last: string } => ({
  before: copy("offer.card.save.title", SLOTS),
  count: copy("offer.card.save.days.title", { ...SLOTS, days: DAYS_SLOT }),
  last: copy("offer.card.save.last.title", SLOTS),
});
