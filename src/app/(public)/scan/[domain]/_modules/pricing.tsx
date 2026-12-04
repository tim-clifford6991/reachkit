// BUILD §4.1 module 6 — the pricing card
//
// The price, four spec rows, the start control and the cancel line. This
// is the one place on the report where a payment is named; nothing above
// it is hidden, blurred, rounded down, locked or marked as available on
// payment (REQ-004 c5), so there is no tier parameter anywhere on this
// screen to pass.
//
// This module mints no copy key: its sentences are `offer.ts`'s. The
// pricing page's veto line takes `VETO.defaultHours` through its `{hours}`
// slot, so the window is written down once, in `constants.ts`; the report's
// says no hours, because the window can be set.
//
// The start control begins checkout (§3, §13): on the report its origin is
// the report's scan (issue #785), on `/pricing` it is scanless.
//
// **It is the report's one solid primary** (DESIGN rule 1). Start keeps
// the fill because it is the paying path; the free-page control is soft.
//
// daisyUI in the route: `card`, `alert`, `btn`; lucide for the ticks.
//
// `refused` is the same additive shape as `startAction`: the surface that
// can start a checkout is the surface that can be refused one, and the line
// belongs to the offer rather than to either page's own frame.
//
// 2026-09-05, issue #19: `startAction` is how the *other* surface that
// carries this offer — `/pricing`, the scanless one — gives that control
// its destination. REQ-021 criterion 4 says that surface states the terms
// "on the same terms the offer at the end of a report states (criterion
// 2)"; the strongest reading of that is one component, rendered twice, so
// the two cannot drift by construction. Everything above the control is
// identical either way; only where Start goes differs — the report screen
// passes its own report-origin action (issue #785).
import type React from "react";
import { Suspense } from "react";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { SETUP_MINUTES, VETO, WEEK_PLAN } from "@/lib/config/constants";
import { LAUNCH_SLOTS, launchState, type LaunchState } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { HOW_FACTS } from "@/app/(public)/_how/facts";
import { BrandMark } from "@/app/_brand/Brand";
import { FLOAT } from "@/ui/lift";
import { barWords } from "../../../_chrome/offer-sentence";
import { ByLaunch } from "../../../_chrome/launch-leaf";
import { Num } from "../_address/measured";
import { WhenRefused } from "../../../pricing/refused";
import type { CheckoutRefusal } from "../../../pricing/state";
import { BarStart, OfferBar } from "./offer-bar";

/** The static pricing page's `refused`: the marker is read in the browser. */
export const REFUSED_IN_QUERY = "query" as const;

type Refused = CheckoutRefusal | null | typeof REFUSED_IN_QUERY;

/** Each refusal's line: the vendor's, or the visitor's network past the checkout limit. */
const REFUSAL_LINE = { refused: "offer.checkout.refused", limited: "offer.checkout.refused.limit" } as const satisfies Record<CheckoutRefusal, CopyKey>;

/** Which of the two approved wordings of the same four terms this card
 *  states.
 *
 *  `report` is the owner's ruling of 2026-09-04 — the four slotted
 *  `offer.cadence.*`/`offer.veto.*` lines, written for the end of a report.
 *  `pricing` is UI-SPEC S4's, which the approved set spells out
 *  unbracketed and ruling 11a therefore makes approved copy (issue #369).
 *
 *  **Same facts, two wordings.** Nothing about what is offered
 *  differs, which is what keeps REQ-021 c4's "on the same terms" true
 *  across the two screens; and neither wording is a draft of the other, so
 *  a ruling is not re-opened by a later drawing. It is not a tier, a
 *  parameter or a branch on identity: it is which screen is speaking. */
export type OfferTerms = "report" | "pricing";

const TERM_LINES: Readonly<Record<OfferTerms, () => readonly string[]>> = {
  report: () => [
    copy("offer.cadence.page", { weekPages: WEEK_PLAN.days }),
    copy("offer.cadence.movement"),
    copy("offer.cadence.visits"),
    copy("offer.veto.window"),
  ],
  pricing: () => [
    copy("landing.pace", { weekPages: WEEK_PLAN.days }),
    copy("pricing.plan.chosen"),
    copy("pricing.plan.rivals", { rivals: String(HOW_FACTS.rivals) }),
    copy("pricing.plan.mail"),
    copy("offer.cadence.visits"),
    // The window is the pin's, in both wordings: one home, two sentences.
    copy("offer.pricing.veto", { hours: String(VETO.defaultHours) }),
  ],
};


/** daisyUI dims a stat's title and description below the contrast floor; this is the page's own muted text. */
const MUTED = "text-base-content/70 whitespace-normal";

/** The launch price beside the list price new customers pay from the end, the reason, and the fixed date. */
function LaunchPrice(p: { left?: boolean }): React.JSX.Element {
  return (
    <div className={`flex flex-col gap-3 ${p.left === true ? "" : "items-center text-center"}`}>
      <span className="badge badge-soft badge-primary">{copy("offer.card.badge", { name: copy("offer.name") })}</span>
      <div className="stats stats-horizontal w-full">
        <div className="stat px-3 whitespace-normal">
          <div className={`stat-title ${MUTED}`}>{copy("offer.card.now.title", LAUNCH_SLOTS)}</div>
          <div className="stat-value">
            <Num figure>{LAUNCH_SLOTS.price}</Num>
          </div>
          <div className={`stat-desc ${MUTED}`}>{copy("offer.card.now.desc")}</div>
        </div>
        {/* The list price is quieter than the launch price, never struck through. */}
        <div className="stat px-3 whitespace-normal">
          <div className={`stat-title ${MUTED}`}>{copy("offer.card.later.title", LAUNCH_SLOTS)}</div>
          <div className={`stat-value text-3xl ${MUTED}`}>
            <Num figure>{LAUNCH_SLOTS.listPrice}</Num>
          </div>
          <div className={`stat-desc ${MUTED}`}>{copy("price.interval")}</div>
        </div>
      </div>
      <p className="text-base-content/70 text-xs">{copy("offer.card.why")}</p>
      <p className="text-base-content/70 text-xs">{copy("offer.card.until", LAUNCH_SLOTS)}</p>
    </div>
  );
}

/** The plain price, as every new customer pays it once the launch has ended. */
function PlainPrice(p: { left?: boolean }): React.JSX.Element {
  return (
    <div className={`flex flex-wrap items-baseline gap-2 ${p.left === true ? "" : "justify-center text-center"}`}>
      <span className="text-5xl leading-none">
        <Num figure>{LAUNCH_SLOTS.listPrice}</Num>
      </span>
      <span className="text-base-content/70 text-sm">{copy("price.interval")}</span>
    </div>
  );
}

/** The money back, under Start in every arm: it is not a launch item and does not end. */
function Guarantee(): React.JSX.Element {
  return (
    <p className="flex items-start gap-2 text-sm">
      <ShieldCheck size={18} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
      <span>
        <span className="font-semibold">{copy("offer.guarantee.title", LAUNCH_SLOTS)}</span> {copy("offer.guarantee.line", LAUNCH_SLOTS)}
      </span>
    </p>
  );
}

/** The price, the terms where this shape puts them under it, the offer, the refusal line where there is one, Start,
 *  the money back and the cancel line under it. */
function PriceBox(p: {
  price: React.ReactNode;
  start: React.ReactNode;
  /** The report's close: a rule sets the free path apart. */
  close?: boolean;
  cancel: string;
  refused?: Refused;
  terms?: React.ReactNode;
  offer: React.ReactNode;
  free?: React.ReactNode;
}): React.JSX.Element {
  const refusedLine = (refusal: CheckoutRefusal): React.JSX.Element => (
    <div role="alert" className="alert alert-error">
      <span>{copy(REFUSAL_LINE[refusal])}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {/* The price alone: no tax wording, for every buyer. */}
      {p.price}
      {p.terms ?? null}
      {p.offer}
      {/* Issue #624: the vendor refused to open checkout. One written line
          on the offer itself, above the control that will try again. */}
      {p.refused === REFUSED_IN_QUERY ? (
        <Suspense fallback={null}>
          <WhenRefused lines={{ refused: refusedLine("refused"), limited: refusedLine("limited") }} />
        </Suspense>
      ) : p.refused ? (
        refusedLine(p.refused)
      ) : null}
      {p.start}
      <Guarantee />
      <p className="text-base-content/70 text-center text-xs">{p.cancel}</p>
      {p.close === true && p.free !== undefined ? <div className="divider my-0" /> : null}
      {p.free ?? null}
    </div>
  );
}

function Terms(p: { specs: readonly string[] }): React.JSX.Element {
  return (
    <ul className="flex list-none flex-col gap-3 p-0 text-left">
      {p.specs.map((line) => (
        <li key={line} className="flex items-start gap-2.5">
          <Check size={16} strokeWidth={1.75} className="text-success mt-1 shrink-0" aria-hidden />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

/** The launch block, where `launch` is set, then the setup promise every buyer gets. */
function Offer(p: { launch: boolean }): React.JSX.Element {
  const promise = <p className="text-sm font-semibold">{copy("offer.promise.call", { minutes: String(SETUP_MINUTES) })}</p>;
  if (!p.launch) return promise;
  return (
    <>
      <div className="border-base-300 flex flex-col gap-3 border-t pt-4">
        <h3 className="text-base font-semibold">{copy("offer.card.title")}</h3>
        <Terms specs={[copy("offer.card.video"), copy("offer.card.checkins"), copy("offer.card.email")]} />
      </div>
      {promise}
    </>
  );
}

/** What a page served at `at` starts from; the leaf corrects it once in the browser. */
const served = (): LaunchState => launchState(now());

/** The phone offer bar: `startAction` is the page's own checkout start, posted from a second form. */
export function PhoneOfferBar(p: { startAction: () => Promise<void>; refused?: Refused }): React.JSX.Element {
  const start = (price: string): React.ReactNode => (
    <form action={p.startAction}>
      <BarStart label={copy("offer.start.priced", { price })} />
    </form>
  );
  return (
    <OfferBar
      served={served()}
      words={{
        ...barWords(),
        promise: copy("offer.banner.promise", { minutes: String(SETUP_MINUTES) }),
        refused: { refused: copy(REFUSAL_LINE.refused), limited: copy(REFUSAL_LINE.limited) },
      }}
      refused={p.refused}
      start={{ launch: start(LAUNCH_SLOTS.price), after: start(LAUNCH_SLOTS.listPrice) }}
    />
  );
}

export function PricingCard(
  p: {
    startAction?: () => Promise<void>;
    terms?: OfferTerms;
    refused?: Refused;
    /** The report's price close (#1068, board `R12-2-Report`): a heading and
     *  the terms on the left, the price and Start in a panel on the right.
     *  The same component and the same facts; only the shape is wider. */
    close?: boolean;
    /** The close's heading, where the report has a sharper one than the offer's. */
    heading?: string;
    /** The one line under that heading. */
    line?: string;
    /** The free path, under Start. */
    free?: React.ReactNode;
  } = {}
): React.JSX.Element {
  const terms = p.terms ?? "report";
  const specs = TERM_LINES[terms]();
  const cancel = copy("pricing.plan.cancel");
  const control = (price: string): React.ReactNode => {
    const start = (
      <button type={p.startAction ? "submit" : "button"} className="btn btn-primary btn-lg btn-block">
        {copy("offer.start.priced", { price })}
        <ArrowRight size={18} strokeWidth={1.75} aria-hidden />
      </button>
    );
    return p.startAction ? <form action={p.startAction}>{start}</form> : start;
  };
  // Below `md` the same action, in a second form, stays in reach once the card's Start scrolls away.
  const bar = p.startAction ? <PhoneOfferBar startAction={p.startAction} refused={p.refused} /> : null;
  // Until the end the launch arm; from it the plain list price, decided once more in the browser on a page built before.
  const box = (a: { left?: boolean; close?: boolean; terms?: React.ReactNode }): React.ReactNode => (
    <ByLaunch
      served={served()}
      launch={
        <PriceBox price={<LaunchPrice left={a.left} />} start={control(LAUNCH_SLOTS.price)} close={a.close} cancel={cancel} refused={p.refused} terms={a.terms} offer={<Offer launch />} free={p.free} />
      }
      after={
        <PriceBox price={<PlainPrice left={a.left} />} start={control(LAUNCH_SLOTS.listPrice)} close={a.close} cancel={cancel} refused={p.refused} terms={a.terms} offer={<Offer launch={false} />} free={p.free} />
      }
    />
  );

  if (p.close === true) {
    return (
      <section className="card border border-(--accent-line) bg-(--accent-bg)">
        <div className="card-body gap-8 p-5 md:p-10 lg:flex-row lg:items-center lg:gap-12">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <h2 className="text-3xl font-bold">{p.heading ?? copy("offer.close.heading")}</h2>
            {p.line === undefined ? null : <p className="max-w-prose">{p.line}</p>}
            <Terms specs={specs} />
            <p className="text-base-content/70 text-sm">{copy("how.steps.part")}</p>
          </div>
          <div className={`bg-base-100 rounded-box shrink-0 p-6 lg:w-96 ${FLOAT}`}>
            {box({ close: true })}
          </div>
        </div>
        {bar}
      </section>
    );
  }

  // The report's card opens on the price; the pricing page's names the plan first.
  const named = terms === "pricing";
  return (
    <section className={`card bg-base-100 ${FLOAT}`}>
      <div className="card-body">
        {named ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="card-title">
              <BrandMark />
              {copy("chrome.wordmark")}
            </h2>
            <span className="badge badge-soft badge-primary font-semibold">{copy("pricing.plan.badge")}</span>
          </div>
        ) : null}
        {box({ left: named, terms: <Terms specs={specs} /> })}
      </div>
      {bar}
    </section>
  );
}
