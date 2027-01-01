// The asks a public page sets between its sections. A page head's Start opens the checkout, every other goes to the offer's price panel; price, clock, places and
// guarantee are the offer card's own parts, so an ask turns with the card at a sale's end and no figure is typed here.
import type React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy } from "@/lib/presentation/copy";
import { HOW_FACTS } from "../_how/facts";
import { FinishedPage } from "../_how/visuals";
import { WebsiteField } from "../_landing/WebsiteField";
import { FIELD_SECTION_ID, SCAN_LOOK_ON_BRAND, SECTION_HEADING } from "../_landing/sections";
import { START_ID } from "../_library/parts";
import { StartButton } from "../scan/[domain]/_modules/offer-bar";
import { PlainPrice, StruckPrice, phased, slotsOf } from "../scan/[domain]/_modules/pricing";

/** A page that draws the offer card passes `#offer`. */
const OFFER_HREF = "/pricing#offer";
const SMALL = "text-base-content/70 text-sm";

const ShortGuarantee = (): React.JSX.Element => <p className="text-sm">{copy("ask.guarantee.short", offerSlots(now()))}</p>;

/** A page head's Start: its press opens the checkout at the day's price. */
export const Start = (p: { action: () => Promise<void> }): React.JSX.Element => (
  <form action={p.action}>{phased((arm) => <StartButton label={copy("offer.start.priced", slotsOf(arm))} className="btn-lg" submit />)}</form>
);

/** The landing hero's paid offer: what is bought, the day's price, and the button that opens the checkout. */
export function HeroOffer(p: { action: () => Promise<void> }): React.JSX.Element {
  return (
    <div className="card border-primary bg-base-100 w-full border-2">
      <div className="card-body gap-3 p-5 text-left">
        <p className="text-lg font-bold text-balance">{copy("landing.hero.paid", { weekPages: HOW_FACTS.weekPages })}</p>
        {phased((arm) => (arm.ends === null ? <PlainPrice s={slotsOf(arm)} small /> : <StruckPrice s={slotsOf(arm)} small />))}
        <form action={p.action} className="w-full">
          <StartButton label={copy("landing.hero.paid.start")} className="btn-lg" submit arrow />
        </form>
        {phased((arm) => (arm.ends === null ? null : <p className="text-sm font-semibold">{copy("offer.locked.ends", slotsOf(arm))}</p>))}
        <ShortGuarantee />
      </div>
    </div>
  );
}

/** The website field with its line, `domain` kept in it where the page already knows one. */
export function Ask(p: { domain?: string }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <WebsiteField domain={p.domain} />
      <p className={SMALL}>{copy("flow.site.under")}</p>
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
          <Link href={OFFER_HREF} prefetch={false} data-ask className="btn btn-lg border-0 bg-white text-(--brand) focus-visible:outline-white!">
            {phased((arm) => copy("offer.start.priced", slotsOf(arm)))}
          </Link>
          <Link href={`/#${FIELD_SECTION_ID}`} className={`${SCAN_LOOK_ON_BRAND} btn-lg`}>
            {copy("flow.site.button")}
          </Link>
        </div>
        <ShortGuarantee />
      </div>
    </section>
  );
}

/** The closing of every public page: the free page's ask beside a finished page to want. */
export function ScoreTeaser(p: { offer?: string }): React.JSX.Element {
  const start = (
    <Link href={p.offer ?? OFFER_HREF} prefetch={false} className="link link-primary inline-flex min-h-11 items-center self-start font-semibold">
      {copy("turn.start")}
    </Link>
  );
  return (
    <section id={START_ID} className="card bg-base-200">
      <div className="card-body grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:p-10">
        <div className="flex min-w-0 flex-col gap-4">
          <h2 className={SECTION_HEADING}>{copy("flow.site.title")}</h2>
          <p className="text-base-content/70 text-xl">{copy("flow.site.lead")}</p>
          <Ask />
          {start}
        </div>
        <FinishedPage />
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
