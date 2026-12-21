// The asks a public page sets between its sections. Each Start goes to the offer's price panel; price, clock, places and
// guarantee are the offer card's own parts, so an ask turns with the card at a sale's end and no figure is typed here.
import type React from "react";
import Link from "next/link";
import { Check, ShieldCheck } from "lucide-react";
import { offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { HOW_FACTS } from "../_how/facts";
import { FieldCta } from "../_landing/FieldCta";
import { ScanForm } from "../_landing/ScanForm";
import { scanFormWords } from "../_landing/scan-form-words";
import { FIELD_SECTION_ID, SECTION_HEADING } from "../_landing/sections";
import { START_ID } from "../_library/parts";
import { Guarantee, phased, Places, PlainPrice, SaleClock, SalePrice, slotsOf } from "../scan/[domain]/_modules/pricing";

/** A page that draws the offer card passes `#offer`. */
const OFFER_HREF = "/pricing#offer";
/** `grow-0`, because a card body stretches its paragraphs. */
const EYEBROW = "text-primary grow-0 text-sm font-semibold tracking-wide uppercase";
const SMALL = "text-base-content/70 text-sm";
/** The solid edge of the block that holds the price. */
const PRICED = `card bg-base-100 ring-primary ring-2 ${FLOAT}`;
/** The quiet way beside a big Start; it wraps, because its label is wider than a phone. */
export const BESIDE_START = "btn btn-lg btn-ghost h-auto min-h-12 max-w-full py-2 whitespace-normal";
const UNKNOWN = "?";

const BANDS = [
  ["band.score.invisible", "badge-error"],
  ["band.score.hard-to-find", "badge-warning"],
  ["band.score.findable", "badge-primary"],
  ["band.score.dominant", "badge-success"],
] as const satisfies readonly (readonly [CopyKey, string])[];

type Offer = { offer?: string };

/** Start, with the day's price, large unless `className` sizes it; `data-ask` hides the offer bar while it is on screen. */
export function Start(p: Offer & { className?: string }): React.JSX.Element {
  return (
    <Link href={p.offer ?? OFFER_HREF} prefetch={false} data-ask className={`btn ${p.className ?? "btn-lg btn-primary"}`}>
      {phased((arm) => copy("offer.start.priced", slotsOf(arm)))}
    </Link>
  );
}

export const ShortGuarantee = (): React.JSX.Element => <p className="text-sm">{copy("ask.guarantee.short", offerSlots(now()))}</p>;

/** The scan beside a Start: soft, its checked address kept, and stacked where the button carries that address. */
function Scan(p: { domain?: string }): React.JSX.Element {
  const domain = p.domain;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {domain === undefined ? (
        <ScanForm soft words={scanFormWords()} />
      ) : (
        <ScanForm key={domain} soft stacked words={scanFormWords(copy("library.close.scan.domain", { domain }))} initial={{ value: domain }} />
      )}
      <p className={SMALL}>{copy("landing.hero.assurance")}</p>
    </div>
  );
}

function Ticks(p: { lines: readonly string[] }): React.JSX.Element {
  return (
    <ul className="flex flex-col gap-2">
      {p.lines.map((line) => (
        <li key={line} className="flex items-start gap-2 font-semibold">
          <Check size={18} strokeWidth={1.75} aria-hidden className="text-success mt-1 shrink-0" />
          <span className="min-w-0">{line}</span>
        </li>
      ))}
    </ul>
  );
}

/** Both ways in, side by side: the free scan, and Start. */
export function TwoDoors(p: Offer & { domain?: string }): React.JSX.Element {
  return (
    <section id={START_ID} className="flex min-w-0 scroll-mt-20 flex-col gap-6">
      <h2 className={`text-center ${SECTION_HEADING}`}>{copy("ask.doors.heading")}</h2>
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card card-border bg-base-100 min-w-0">
          <div className="card-body gap-4">
            <p className={EYEBROW}>{copy("ask.doors.scan.eyebrow")}</p>
            <h3 className="text-2xl font-bold">{copy("ask.doors.scan.title")}</h3>
            <Ticks lines={[copy("ask.doors.scan.score"), copy("ask.doors.scan.rivals"), copy("ask.doors.scan.page")]} />
            <Scan domain={p.domain} />
          </div>
        </div>
        <div className={`${PRICED} min-w-0`}>
          <div className="card-body gap-4">
            <p className={EYEBROW}>{phased((arm) => copy(arm.ends === null ? "ask.doors.start.eyebrow.standing" : "ask.doors.start.eyebrow", slotsOf(arm)))}</p>
            <h3 className="text-2xl font-bold">{copy("ask.doors.start.title")}</h3>
            {phased((arm) => (arm.ends === null ? <PlainPrice s={slotsOf(arm)} /> : <SalePrice s={slotsOf(arm)} />))}
            <Ticks lines={[copy("ask.doors.start.pages", { weekPages: HOW_FACTS.weekPages }), copy("offer.week"), copy("landing.plan.terms")]} />
            <Start offer={p.offer} className="btn-lg btn-primary btn-block" />
            <Guarantee />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Each band's words: the closing band's, About's, the one after the landing's eight jobs, the tools index's, the scan library's, and those under a tool's result. */
const BAND = {
  close: ["ask.band.heading", "ask.band.line"],
  about: ["about.close.heading", "ask.band.line"],
  jobs: ["landing.jobs.band", "offer.week"],
  tools: ["tools.ask.heading", "ask.band.line"],
  scans: ["scans.ask.heading", "ask.band.line"],
  result: ["tools.ask.page.heading", "tools.ask.page.line"],
} as const satisfies Record<string, readonly [CopyKey, CopyKey]>;

const BAND_SCAN = "btn btn-lg border-white/40 bg-transparent text-white focus-visible:outline-white!";

/** Full width and loud, with a heading that answers the section above; its scan goes to the page's own field.
 *  `small` is for a page with no field: its scan goes to the landing's. `otherField` is the second section of a page
 *  that draws its field once per width. */
export function PurpleBand(p: Offer & { variant: keyof typeof BAND; small?: true; otherField?: string }): React.JSX.Element {
  const [heading, line] = BAND[p.variant];
  return (
    <section className="card bg-(--brand) text-white">
      <div className={`card-body items-center gap-3.5 px-5 text-center ${p.small ? "py-8" : "py-10 lg:py-16"}`}>
        {/* Important, because a library page sets its headings' ink from above. */}
        <h2 className={`text-white! ${SECTION_HEADING}`}>{copy(heading)}</h2>
        <p className="text-lg">{copy(line, { weekPages: HOW_FACTS.weekPages })}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Start offer={p.offer} className="btn-lg border-0 bg-white text-(--brand) focus-visible:outline-white!" />
          {p.small ? (
            <Link href={`/#${FIELD_SECTION_ID}`} className={BAND_SCAN}>
              {copy("landing.submit.label")}
            </Link>
          ) : (
            <FieldCta section={START_ID} other={p.otherField} label={copy("landing.submit.label")} className={BAND_SCAN} />
          )}
        </div>
        <ShortGuarantee />
      </div>
    </section>
  );
}

/** The price, the clock and places, then Start, in one row; standing, the price and Start alone. */
export function OfferStrip(p: Offer): React.JSX.Element {
  return phased((arm) => {
    const s = slotsOf(arm);
    const start = (
      <div className="flex min-w-0 flex-col items-start gap-3">
        <Start offer={p.offer} />
        <Guarantee />
      </div>
    );
    return (
      <section className={PRICED}>
        <div className={`card-body grid grid-cols-1 items-center gap-6 p-4 sm:p-6 ${arm.ends === null ? "sm:grid-cols-2" : "lg:grid-cols-3"}`}>
          {arm.ends === null ? (
            <PlainPrice s={s} />
          ) : (
            <>
              <div className="flex min-w-0 flex-col gap-2">
                <SalePrice s={s} />
                <p className="text-success font-semibold">{copy("offer.save", s)}</p>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <SaleClock ends={arm.ends} s={s} line={copy("offer.ends", s)} />
                <Places s={s} />
              </div>
            </>
          )}
          {start}
        </div>
      </section>
    );
  });
}

/** The visitor's own score as the question, its ring whole so it never reads as a score. A page that also draws
 *  Two Doors gives this its own `id`, so `#start` names one field. */
export function ScoreTeaser(p: Offer & { id?: string }): React.JSX.Element {
  return (
    <section id={p.id ?? START_ID} className="card bg-base-200 scroll-mt-20">
      <div className="card-body grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:p-10">
        <div className="flex min-w-0 flex-col items-start gap-3">
          <span aria-hidden data-score className="radial-progress text-primary text-4xl font-bold after:hidden" style={{ "--value": 100, "--size": "6rem", "--thickness": "8px" } as React.CSSProperties}>
            {UNKNOWN}
          </span>
          <p className={EYEBROW}>{copy("landing.glance.free")}</p>
          <h2 className={SECTION_HEADING}>{copy("ask.score.heading")}</h2>
          <p className="text-base-content/70 text-xl">{copy("ask.score.line")}</p>
          <ul className="flex flex-wrap gap-2">
            {BANDS.map(([band, tone]) => (
              <li key={band} className={`badge badge-soft badge-lg font-semibold ${tone}`}>
                {copy(band)}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Scan />
          <div className="flex min-w-0 flex-col items-start gap-2">
            <p className="font-semibold">{copy("ask.score.start")}</p>
            <Start offer={p.offer} />
            <ShortGuarantee />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Leads with the refund. `scanFirst` is where the free report starts; left out where the page already links it. */
export function GuaranteeCard(p: Offer & { scanFirst?: string }): React.JSX.Element {
  const s = offerSlots(now());
  return (
    <section className="card card-border bg-base-100">
      <div className="card-body items-center gap-4 text-center lg:p-10">
        <span className="bg-success/10 text-success grid size-14 place-items-center rounded-full">
          <ShieldCheck size={28} strokeWidth={1.75} aria-hidden />
        </span>
        <p className={EYEBROW}>{copy("offer.guarantee.title", s)}</p>
        <h2 className={SECTION_HEADING}>{copy("ask.guarantee.heading")}</h2>
        <p className="text-base-content/70 max-w-2xl text-xl">{copy("offer.guarantee.how")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Start offer={p.offer} />
          {p.scanFirst === undefined ? null : (
            <Link href={p.scanFirst} className={BESIDE_START}>
              {copy("pricing.scan.first")}
            </Link>
          )}
        </div>
        <p className={SMALL}>{copy("pricing.plan.cancel")}</p>
      </div>
    </section>
  );
}
