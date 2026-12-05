// BUILD §4.1 module 6 — the pricing card
//
// What you get with its cost elsewhere, the price, the founder's extras, the
// start control, the money back and the sources. This is the one place on the report where a payment is named; nothing above
// it is hidden, blurred, rounded down, locked or marked as available on
// payment (REQ-004 c5), so there is no tier parameter anywhere on this
// screen to pass.
//
// This module mints no copy key: its sentences are `offer.ts`'s.
//
// The start control begins checkout (§3, §13): on the report its origin is
// the report's scan (issue #785), on `/pricing` it is scanless.
//
// **It is the report's one solid primary** (DESIGN rule 1). Start keeps
// the fill because it is the paying path; the free-page control is soft.
//
// daisyUI in the route: `card`, `stats`, `list`, `badge`, `alert`, `btn`; lucide for the icons.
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
import { ArrowRight, CalendarClock, ShieldCheck } from "lucide-react";
import { SETUP_MINUTES } from "@/lib/config/constants";
import { LAUNCH_SLOTS, launchState, type LaunchState } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { BrandMark } from "@/app/_brand/Brand";
import { FLOAT } from "@/ui/lift";
import { barWords } from "../../../_chrome/offer-sentence";
import { ArmText, ByLaunch } from "../../../_chrome/launch-leaf";
import { Num } from "../_address/measured";
import { WhenRefused } from "../../../pricing/refused";
import type { CheckoutRefusal } from "../../../pricing/state";
import { BarStart, OfferBar } from "./offer-bar";
import { Extras, saveWords, Sources, Stack, StartLeft } from "./offer-stack";

/** The static pricing page's `refused`: the marker is read in the browser. */
export const REFUSED_IN_QUERY = "query" as const;

type Refused = CheckoutRefusal | null | typeof REFUSED_IN_QUERY;

/** Each refusal's line: the vendor's, or the visitor's network past the checkout limit. */
const REFUSAL_LINE = { refused: "offer.checkout.refused", limited: "offer.checkout.refused.limit" } as const satisfies Record<CheckoutRefusal, CopyKey>;

/** daisyUI dims a stat's title and description below the contrast floor; this is the page's own muted text. */
const MUTED = "text-base-content/70 whitespace-normal";

/** The saving heading, the launch price beside what new customers pay from the end, the reason, and the fixed date. */
function LaunchPrice(p: { served: LaunchState; center: boolean }): React.JSX.Element {
  return (
    <div className={`flex flex-col gap-3 ${p.center ? "items-center text-center" : ""}`}>
      <h3 className="text-2xl font-bold text-balance">
        <ArmText served={p.served} words={saveWords()} />
      </h3>
      {/* Two figures, the launch price first; never struck through: the difference is carried by size, order and words. */}
      <div className="stats stats-horizontal w-full">
        <div className="stat px-3 whitespace-normal">
          <div className={`stat-title ${MUTED}`}>{copy("offer.card.now.title", LAUNCH_SLOTS)}</div>
          <div className="stat-value text-primary">
            <Num figure>{LAUNCH_SLOTS.price}</Num>
          </div>
          <div className="stat-desc text-base-content font-semibold whitespace-normal">{copy("offer.card.now.desc", LAUNCH_SLOTS)}</div>
        </div>
        <div className="stat px-3 whitespace-normal">
          <div className={`stat-title ${MUTED}`}>{copy("offer.card.later.title")}</div>
          <div className="stat-value text-base-content text-3xl">
            <Num figure>{LAUNCH_SLOTS.listPrice}</Num>
          </div>
          <div className={`stat-desc ${MUTED}`}>{copy("offer.card.later.desc", LAUNCH_SLOTS)}</div>
        </div>
      </div>
      <p className="text-base-content/70 text-sm">{copy("offer.card.why")}</p>
      <p className="text-sm">{copy("offer.card.start.now")}</p>
      <p className={`flex items-start gap-2 text-sm font-semibold ${p.center ? "justify-center" : ""}`}>
        <CalendarClock size={18} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
        {copy("offer.card.until", LAUNCH_SLOTS)}
      </p>
    </div>
  );
}

/** The plain price, as every new customer pays it once the launch has ended, and when the work starts. */
function PlainPrice(p: { center: boolean }): React.JSX.Element {
  return (
    <div className={`flex flex-col gap-3 ${p.center ? "items-center text-center" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-5xl leading-none">
          <Num figure>{LAUNCH_SLOTS.listPrice}</Num>
        </span>
        <span className="text-base-content/70 text-sm">{copy("price.interval")}</span>
      </div>
      <p className="text-sm">{copy("offer.card.start.now")}</p>
    </div>
  );
}

/** The named money back, under Start in every arm: it is not a launch item and does not end. */
function Guarantee(): React.JSX.Element {
  return (
    <p className="flex items-start gap-2 text-sm">
      <ShieldCheck size={18} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
      <span>
        <span className="font-semibold">{copy("offer.guarantee.title", LAUNCH_SLOTS)}</span> {`${copy("offer.guarantee.line", LAUNCH_SLOTS)} ${copy("offer.guarantee.keep")}`}
      </span>
    </p>
  );
}

/** The price, the refusal line where there is one, Start, the places left, the money back, the cancel line and the free path. */
function PriceBox(p: { price: React.ReactNode; start: React.ReactNode; left?: React.ReactNode; close: boolean; refused?: Refused; free?: React.ReactNode }): React.JSX.Element {
  const refusedLine = (refusal: CheckoutRefusal): React.JSX.Element => (
    <div role="alert" className="alert alert-error">
      <span>{copy(REFUSAL_LINE[refusal])}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {/* The price alone: no tax wording, for every buyer. */}
      {p.price}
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
      {p.left ?? null}
      <Guarantee />
      <p className="text-base-content/70 text-center text-xs">{copy("pricing.plan.cancel")}</p>
      {p.close && p.free !== undefined ? <div className="divider my-0" /> : null}
      {p.free ?? null}
    </div>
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

/**
 * One card in three parts, in one DOM order at every width: what you get, then the price and Start, then the sources.
 * From `lg` the first two sit side by side and the sources run under both.
 */
export function PricingCard(
  p: {
    startAction?: () => Promise<void>;
    refused?: Refused;
    /** The report's price close (#1068, board `R12-2-Report`): the report's
     *  own heading and line open the card, and the price sits in a panel. */
    close?: boolean;
    /** The close's heading, where the report has a sharper one than the offer's. */
    heading?: string;
    /** The one line under that heading. */
    line?: string;
    /** The free path, under Start. */
    free?: React.ReactNode;
    /** The founder places taken, read on the server; left out, the browser reads them once. */
    taken?: number | null;
  } = {}
): React.JSX.Element {
  const close = p.close === true;
  const at = served();
  const control = (price: string): React.ReactNode => {
    const start = (
      <button type={p.startAction ? "submit" : "button"} className="btn btn-primary btn-lg btn-block h-auto min-h-12 py-3 text-balance">
        {copy("offer.start.priced", { price })}
        <ArrowRight size={18} strokeWidth={1.75} aria-hidden />
      </button>
    );
    return p.startAction ? <form action={p.startAction}>{start}</form> : start;
  };
  // Below `md` the same action, in a second form, stays in reach from the card's top.
  const bar = p.startAction ? <PhoneOfferBar startAction={p.startAction} refused={p.refused} /> : null;
  // Until the end the launch arm; from it the plain list price, decided once more in the browser on a page built before.
  const box = (
    <ByLaunch
      served={at}
      launch={
        <PriceBox
          price={<LaunchPrice served={at} center={close} />}
          start={control(LAUNCH_SLOTS.price)}
          left={<StartLeft taken={p.taken} />}
          close={close}
          refused={p.refused}
          free={p.free}
        />
      }
      after={<PriceBox price={<PlainPrice center={close} />} start={control(LAUNCH_SLOTS.listPrice)} close={close} refused={p.refused} free={p.free} />}
    />
  );
  const top = close ? (
    <>
      <h2 className="text-3xl font-bold">{p.heading ?? copy("offer.close.heading")}</h2>
      {p.line === undefined ? null : <p className="max-w-prose">{p.line}</p>}
    </>
  ) : (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="card-title">
          <BrandMark />
          {copy("chrome.wordmark")}
        </h2>
        <span className="badge badge-soft badge-primary font-semibold">{copy("pricing.plan.badge")}</span>
      </div>
      <ByLaunch served={at} launch={<span className="badge badge-soft badge-primary self-start">{copy("offer.card.badge", { name: copy("offer.name") })}</span>} after={null} />
      <h3 className="text-2xl font-bold text-balance">{copy("offer.card.found.title")}</h3>
      <p className="max-w-prose">{copy("offer.card.lead", { minutes: String(SETUP_MINUTES) })}</p>
    </>
  );

  return (
    <section data-offer-card className={close ? "card border border-(--accent-line) bg-(--accent-bg)" : `card bg-base-100 ${FLOAT}`}>
      <div className="card-body gap-8 p-5 md:p-10">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <div className="flex flex-col gap-4">{top}</div>
            <Stack served={at} />
            <ByLaunch served={at} launch={<Extras taken={p.taken} />} after={null} />
            {close ? <p className="text-base-content/70 text-sm">{copy("how.steps.part")}</p> : null}
          </div>
          <div className={`min-w-0 shrink-0 lg:w-96 ${close ? `bg-base-100 rounded-box p-6 ${FLOAT}` : ""}`}>{box}</div>
        </div>
        <Sources served={at} />
      </div>
      {bar}
    </section>
  );
}
