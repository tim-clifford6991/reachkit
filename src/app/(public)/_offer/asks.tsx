// The asks a public page sets between its sections. Each Start goes to the offer's price panel; price, clock, places and
// guarantee are the offer card's own parts, so an ask turns with the card at a sale's end and no figure is typed here.
import type React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { flowOpen, turned } from "@/lib/free-page/turn";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FinishedPage } from "../_how/visuals";
import { WebsiteField } from "../_landing/WebsiteField";
import { FIELD_SECTION_ID, SCAN_LOOK_ON_BRAND, SECTION_HEADING } from "../_landing/sections";
import { START_ID } from "../_library/parts";
import { phased, slotsOf } from "../scan/[domain]/_modules/pricing";

/** A page that draws the offer card passes `#offer`. */
const OFFER_HREF = "/pricing#offer";
const SMALL = "text-base-content/70 text-sm";
const UNKNOWN = "?";

const BANDS = [
  ["band.score.invisible", "badge-error"],
  ["band.score.hard-to-find", "badge-warning"],
  ["band.score.findable", "badge-primary"],
  ["band.score.dominant", "badge-success"],
] as const satisfies readonly (readonly [CopyKey, string])[];

type Offer = { offer?: string };

/** Start, with the day's price, large unless `className` sizes it; `data-ask` is what the motion leaf pulses. */
export function Start(p: Offer & { className?: string }): React.JSX.Element {
  return (
    <Link href={p.offer ?? OFFER_HREF} prefetch={false} data-ask className={`btn ${p.className ?? "btn-lg btn-primary"}`}>
      {phased((arm) => copy("offer.start.priced", slotsOf(arm)))}
    </Link>
  );
}

export const ShortGuarantee = (): React.JSX.Element => <p className="text-sm">{copy("ask.guarantee.short", offerSlots(now()))}</p>;

/** The website field with its line, `domain` kept in it where the page already knows one. */
export function Ask(p: { domain?: string }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <WebsiteField domain={p.domain} />
      <p className={SMALL}>{turned("landing.hero.assurance")}</p>
    </div>
  );
}

/** The legal pages' close; they hold no field, so its scan goes to the landing's. */
export function PurpleBand(): React.JSX.Element {
  return (
    <section className="card bg-(--brand) text-white">
      <div className="card-body items-center gap-3.5 px-5 py-8 text-center">
        {/* Important, because a legal page sets its headings' ink from above. */}
        <h2 className={`text-white! ${SECTION_HEADING}`}>{copy("ask.band.heading")}</h2>
        <p className="text-lg">{copy("ask.band.line")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Start className="btn-lg border-0 bg-white text-(--brand) focus-visible:outline-white!" />
          <Link href={`/#${FIELD_SECTION_ID}`} className={`${SCAN_LOOK_ON_BRAND} btn-lg`}>
            {turned("landing.submit.label")}
          </Link>
        </div>
        <ShortGuarantee />
      </div>
    </section>
  );
}

/** The closing of every public page: a finished page to want once the free page is open; until then the visitor's own score as the question,
 *  its ring whole so it never reads as a score. `domain` is the site a tool was just asked about, kept in the field. */
export function ScoreTeaser(p: Offer & { domain?: string }): React.JSX.Element {
  const start = (
    <Link href={p.offer ?? OFFER_HREF} prefetch={false} className="link link-primary inline-flex min-h-11 items-center self-start font-semibold">
      {turned("ask.score.start")}
    </Link>
  );
  if (flowOpen())
    return (
      <section id={START_ID} className="card bg-base-200">
        <div className="card-body grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:p-10">
          <div className="flex min-w-0 flex-col gap-4">
            <h2 className={SECTION_HEADING}>{copy("flow.site.title")}</h2>
            <p className="text-base-content/70 text-xl">{copy("flow.site.lead")}</p>
            <Ask domain={p.domain} />
            {start}
          </div>
          <FinishedPage />
        </div>
      </section>
    );
  return (
    <section id={START_ID} className="card bg-base-200">
      <div className="card-body grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:p-10">
        <div className="flex min-w-0 flex-col items-start gap-3">
          <span aria-hidden data-score className="radial-progress text-primary text-4xl font-bold after:hidden" style={{ "--value": 100, "--size": "6rem", "--thickness": "8px" } as React.CSSProperties}>
            {UNKNOWN}
          </span>
          <h2 className={SECTION_HEADING}>{copy("ask.score.heading")}</h2>
          <p className="text-base-content/70 text-xl">{copy("ask.score.line")}</p>
          <p className="text-base-content/70 text-xl">{copy("ask.score.more")}</p>
          <ul className="flex flex-wrap gap-2">
            {BANDS.map(([band, tone]) => (
              <li key={band} className={`badge badge-soft badge-lg font-semibold ${tone}`}>
                {copy(band)}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Ask domain={p.domain} />
          {start}
        </div>
      </div>
    </section>
  );
}

/** The refund, and how to ask for it. */
export function GuaranteeCard(): React.JSX.Element {
  return (
    <section className="card card-border bg-base-100">
      <div className="card-body items-center gap-4 text-center lg:p-10">
        <span className="bg-success/10 text-success grid size-14 place-items-center rounded-full">
          <ShieldCheck size={28} strokeWidth={1.75} aria-hidden />
        </span>
        <h2 className={SECTION_HEADING}>{copy("ask.guarantee.heading")}</h2>
        <p className="text-base-content/70 max-w-2xl text-xl">{copy("ask.guarantee.line", offerSlots(now()))}</p>
      </div>
    </section>
  );
}
