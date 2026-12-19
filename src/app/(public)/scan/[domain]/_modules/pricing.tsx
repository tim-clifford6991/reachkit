// The one offer card (boards OfferCard, OfferCardStates), on the report and on `/pricing`; only where Start goes differs.
//
// The sale's name, what we do in four tiles, the founder bonuses while places are left, then the price panel, the one part
// that changes by phase. Every phase is written on the server and the browser's clock picks one, so the card turns at a
// sale's end without a reload. No figure is typed: each comes from the constants through a slot.
//
// Nothing above Start is hidden, blurred, locked or marked as available on payment (REQ-004 c5). Start is the report's
// one solid primary (DESIGN rule 1). A refused checkout's line sits on the card above the Start that will try again.
import type React from "react";
import { Suspense } from "react";
import { CircleCheck, Gift, ShieldCheck } from "lucide-react";
import { FOUNDING_ENDS_AT, OFFER_CHECKIN_DAYS, OFFER_VIDEO_DAYS, PRICE_BOOK, TRACKED_PROMPTS } from "@/lib/config/constants";
import { LEFT_SLOT, SALES, offerSlots, type Phase } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { HOW_FACTS } from "@/app/(public)/_how/facts";
import { AGENCY_BENCHMARK } from "@/app/(public)/_how/specimen";
import { ByPhase, ByPlaces, PlacesText, type ClockUnits } from "../../../_chrome/launch-leaf";
import { WhenRefused } from "../../../pricing/refused";
import type { CheckoutRefusal } from "../../../pricing/state";
import { Deadline, OfferBar, StartButton, type BarArm } from "./offer-bar";

/** The static pricing page's `refused`: the marker is read in the browser. */
export const REFUSED_IN_QUERY = "query" as const;

type Refused = CheckoutRefusal | null | typeof REFUSED_IN_QUERY;

/** Each refusal's line: the vendor's, or the visitor's network past the checkout limit. */
const REFUSAL_LINE = { refused: "offer.checkout.refused", limited: "offer.checkout.refused.limit" } as const satisfies Record<CheckoutRefusal, CopyKey>;

/** Each phase's slots, read at its last moment; the standing price reads the moment the sale ends. */
const ARMS = [
  ...SALES.map((sale) => ({ phase: sale.phase as Phase, ends: sale.ends as number | null, name: sale.name as CopyKey })),
  { phase: "standing" as Phase, ends: null, name: null },
];
export const slotsOf = (arm: (typeof ARMS)[number]) => {
  const s = offerSlots(new Date((arm.ends ?? Date.parse(FOUNDING_ENDS_AT)) - 1));
  return { ...s, price: arm.ends === null ? s.standardPrice : s.price, avatar: "", days: s.guaranteeDays };
};

const units = (): ClockUnits => [copy("offer.clock.days"), copy("offer.clock.hours"), copy("offer.clock.minutes"), copy("offer.clock.seconds")];
const NAME: Record<Phase, CopyKey> = { launch: "offer.band.launch", standing: "offer.band.standing" };

/** Each arm of `draw`, by phase, picked by the browser's clock. */
export const phased = (draw: (arm: (typeof ARMS)[number]) => React.ReactNode): React.JSX.Element => (
  <ByPhase builtAt={now().getTime()} arms={Object.fromEntries(ARMS.map((arm) => [arm.phase, draw(arm)]))} />
);

const TILES = [
  { name: "offer.tile.write", lines: ["offer.tile.write.1", "offer.tile.write.2", "offer.tile.write.3"] },
  { name: "offer.tile.publish", lines: ["offer.tile.publish.1", "offer.tile.publish.2", "offer.tile.publish.3"] },
  { name: "offer.tile.track", lines: ["offer.tile.track.1", "offer.tile.track.2", "offer.tile.track.3"] },
  { name: "offer.tile.report", lines: ["offer.tile.report.1", "offer.tile.report.2", "offer.tile.report.3"] },
] as const satisfies readonly { name: CopyKey; lines: readonly CopyKey[] }[];

const BONUSES = ["offer.bonus.call", "offer.bonus.video", "offer.bonus.checkins", "offer.bonus.direct"] as const satisfies readonly CopyKey[];

const workSlots = () => ({
  weekPages: HOW_FACTS.weekPages,
  answers: TRACKED_PROMPTS.PANEL * TRACKED_PROMPTS.ENGINES,
  searches: PRICE_BOOK.RANKED_PAID_ROWS,
  competitors: HOW_FACTS.rivals,
});

/** What we do every week, in four tiles; one column on a phone. */
export function Work(p: { className?: string }): React.JSX.Element {
  return (
    <ul className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${p.className ?? ""}`}>
      {TILES.map((tile) => (
        <li key={tile.name} className="rounded-box flex flex-col gap-2 bg-(--accent-bg) p-4">
          <p className="text-primary text-xs font-bold tracking-widest uppercase">{copy("offer.tile.eyebrow")}</p>
          <h3 className="text-lg font-bold">{copy(tile.name)}</h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {tile.lines.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <CircleCheck size={16} strokeWidth={1.75} aria-hidden className="text-primary mt-0.5 shrink-0" />
                {copy(line, workSlots())}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** The four founder bonuses and why there are only so many; in the launch, while a place is left. */
function Bonuses(p: { taken?: number | null }): React.JSX.Element {
  const s = offerSlots(now());
  const slots = { ...s, count: BONUSES.length, videoHours: OFFER_VIDEO_DAYS * 24, firstCheckIn: OFFER_CHECKIN_DAYS[0], lastCheckIn: OFFER_CHECKIN_DAYS[1] };
  return (
    <ByPlaces
      served={p.taken}
      hold
      gone={null}
      open={
        <div className="rounded-box bg-base-200 flex flex-col gap-3 p-4">
          <p className="font-bold">{copy("offer.bonuses", slots)}</p>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {BONUSES.map((bonus) => (
              <li key={bonus} className="flex items-start gap-2">
                <Gift size={16} strokeWidth={1.75} aria-hidden className="text-primary mt-1 shrink-0" />
                <span className="flex flex-col">
                  <span className="font-semibold">{copy(bonus, slots)}</span>
                  <span className="text-base-content/70 text-sm">{copy(`${bonus}.line` as CopyKey, slots)}</span>
                </span>
              </li>
            ))}
          </ul>
          {copy("offer.bonuses.why", slots)
            .split("\n")
            .map((line) => (
              <p key={line} className="text-base-content/70 text-sm">
                {line}
              </p>
            ))}
        </div>
      }
    />
  );
}

/** The solid purple price block of a sale: the struck standard price, the tag, the sale's price; read aloud as one line. */
export function SalePrice(p: { s: ReturnType<typeof slotsOf> }): React.JSX.Element {
  return (
    <div className="rounded-box flex flex-col gap-2 bg-(--brand) p-5 text-white">
      <div className="flex items-center justify-between gap-2">
        <span aria-hidden className="text-xs font-semibold tracking-wider uppercase">
          {copy("offer.price.standard")}
        </span>
        <span className="badge border-0 bg-white font-bold text-(--brand)">
          <span aria-hidden>{copy("offer.price.off", p.s)}</span>
          <span className="sr-only">{copy("offer.price.off.said", p.s)}</span>
        </span>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="sr-only">
          {copy("offer.banner.standard", p.s)} {p.s.price} {copy("price.interval")}
        </span>
        <s aria-hidden className="text-3xl decoration-2">
          {p.s.standardPrice}
        </s>
        <span aria-hidden className="text-6xl leading-none font-bold">
          {p.s.price}
        </span>
        <span aria-hidden className="text-sm">
          {copy("price.interval")}
        </span>
      </p>
    </div>
  );
}

/** The report's first page; not imported from its card, which would bring a client leaf into the landing's script. */
const FIRST_PAGE = "#first-page";

/** `text` with its words `link` linking to the report's first page. */
function linked(text: string, link: string): React.ReactNode {
  const [before, after] = text.split(link);
  return (
    <>
      {before}
      <a href={FIRST_PAGE} className="link">
        {link}
      </a>
      {after}
    </>
  );
}

/** The plain standing price. */
export function PlainPrice(p: { s: ReturnType<typeof slotsOf> }): React.JSX.Element {
  return (
    <p className="flex flex-wrap items-baseline gap-2">
      <span className="text-6xl leading-none font-bold">{p.s.price}</span>
      <span className="text-sm opacity-70">{copy("price.interval")}</span>
    </p>
  );
}

/** A sale's clock under its line; the last hours say so. */
export function SaleClock(p: { ends: number; s: ReturnType<typeof slotsOf>; line: string; timer?: string; chip?: string }): React.JSX.Element {
  return <Deadline builtAt={now().getTime()} ends={p.ends} chip={p.chip} words={{ ends: p.line, last: copy("offer.ends.last"), timer: p.timer ?? copy("offer.banner.timer", p.s), units: units() }} />;
}

/** The launch places left; its height, two lines on a phone, is held from first paint, so what follows never moves when the count arrives. */
export function Places(p: { s: ReturnType<typeof slotsOf>; taken?: number | null; badge?: string }): React.JSX.Element {
  return (
    <div className={`flex items-center justify-center ${p.badge === undefined ? "min-h-9 max-sm:min-h-15" : "min-h-8"}`}>
      <ByPlaces
        served={p.taken}
        gone={<p className="text-center text-sm font-semibold">{copy("offer.places.gone", p.s)}</p>}
        open={<PlacesText served={p.taken} left={copy("offer.places.left", { left: LEFT_SLOT, places: p.s.places })} all={copy("offer.places.all", p.s)} className={p.badge ?? "badge badge-soft badge-warning badge-lg h-auto w-full py-1 text-center font-semibold whitespace-normal"} />}
      />
    </div>
  );
}

/** The money back, said under a Start. */
export function Guarantee(): React.JSX.Element {
  return (
    <p className="flex items-start gap-2 text-sm">
      <ShieldCheck size={18} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
      <span>
        <span className="block font-semibold">{copy("offer.guarantee.title", offerSlots(now()))}</span>
        {copy("offer.guarantee.line")}
      </span>
    </p>
  );
}

/** Under Start, a quiet way to the page's scan field for anyone not ready yet. */
const ScanFirst = (p: { href?: string }): React.ReactNode =>
  p.href === undefined ? null : (
    <a href={p.href} className="link link-primary inline-flex min-h-6 items-center self-start text-sm">
      {copy("pricing.scan.first")}
    </a>
  );

/** The landing's price heading turns with its band in the browser, so the static page never shows two prices. */
export const PriceHeading = (): React.JSX.Element => phased((arm) => copy("landing.price.heading", slotsOf(arm)));

/** The price band: in a sale its name, the price block, the lock and the clock, and the launch places; standing, the plain price.
 *  Given `startAction`, Start follows with the money back and `scanFirst`'s link under it. */
export function PriceBand(p: { startAction?: () => Promise<void>; scanFirst?: string } = {}): React.JSX.Element {
  return phased((arm) => {
    const s = slotsOf(arm);
    const start = p.startAction ? (
      <>
        <form action={p.startAction}>
          <StartButton label={copy("offer.start.priced", s)} className="btn-lg h-auto min-h-12 py-3 text-balance" submit />
        </form>
        <Guarantee />
        <ScanFirst href={p.scanFirst} />
      </>
    ) : null;
    if (arm.ends === null || arm.name === null)
      return (
        <div className="flex flex-col gap-4">
          <PlainPrice s={s} />
          {start}
        </div>
      );
    return (
      <div className="flex flex-col gap-4">
        <span className="badge badge-soft badge-primary">{copy(arm.name, s)}</span>
        <SalePrice s={s} />
        <SaleClock ends={arm.ends} s={s} line={copy("offer.locked.never", s)} />
        {arm.phase === "launch" ? <Places s={s} /> : null}
        {start}
      </div>
    );
  });
}

/** The scan wait's teaser, nothing to press: in a sale its price and clock, after it the standing price's line alone. */
export function PriceTeaser(): React.JSX.Element {
  return phased((arm) => {
    const s = slotsOf(arm);
    return (
      <section className="card border-primary bg-base-100 border-2" aria-labelledby="price-teaser">
        <div className="card-body gap-4 p-5">
          <h2 id="price-teaser" className="text-lg font-bold">
            {copy(arm.ends === null ? "offer.teaser.standing" : "offer.teaser", s)}
          </h2>
          {arm.ends === null ? null : (
            <>
              <SalePrice s={s} />
              <SaleClock ends={arm.ends} s={s} line={copy("offer.teaser.ends", { weekPages: String(HOW_FACTS.weekPages) })} timer={copy("offer.teaser.timer", s)} />
            </>
          )}
        </div>
      </section>
    );
  });
}

/** One phase's price panel: the price, what it keeps, the clock and places in a sale, then Start and what follows it. */
function Panel(p: { arm: (typeof ARMS)[number]; start: React.ReactNode; refused?: Refused; taken?: number | null; firstPage?: boolean; scanFirst?: string }): React.JSX.Element {
  const s = slotsOf(p.arm);
  const refusedLine = (refusal: CheckoutRefusal): React.JSX.Element => (
    <div role="alert" className="alert alert-error">
      <span>{copy(REFUSAL_LINE[refusal])}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {p.arm.ends === null ? (
        <PlainPrice s={s} />
      ) : (
        <>
          <SalePrice s={s} />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{copy("offer.locked")}</p>
            <p className="text-success font-semibold">{copy("offer.save", s)}</p>
          </div>
          <SaleClock ends={p.arm.ends} s={s} line={copy("offer.ends", s)} />
          {p.arm.phase === "launch" ? <Places s={s} taken={p.taken} /> : null}
        </>
      )}
      {p.refused === REFUSED_IN_QUERY ? (
        <Suspense fallback={null}>
          <WhenRefused lines={{ refused: refusedLine("refused"), limited: refusedLine("limited") }} />
        </Suspense>
      ) : p.refused ? (
        refusedLine(p.refused)
      ) : null}
      {p.start}
      <Guarantee />
      <ScanFirst href={p.scanFirst} />
      <p className="text-base-content/70 text-sm">{copy("pricing.plan.cancel")}</p>
      {p.firstPage !== false && <p className="text-base-content/70 text-center text-sm">{p.firstPage ? linked(copy("offer.free"), copy("offer.free.link")) : copy("offer.free")}</p>}
    </div>
  );
}

/** The offer bar's words and Starts, by phase; `pinned` is the report's and first page's own phone bar. */
export function StartBar(p: { startAction: () => Promise<void>; refused?: Refused; pinned?: boolean }): React.JSX.Element {
  const arms = Object.fromEntries(
    ARMS.map((arm): [Phase, BarArm] => {
      const s = slotsOf(arm);
      const start = (
        <form action={p.startAction} className="shrink-0">
          <StartButton label={copy("offer.start.priced", s)} className="min-h-11" submit />
        </form>
      );
      const said = `${copy("offer.banner.standard", s)} ${s.price}`;
      return [arm.phase, { start, price: s.price, sale: arm.ends === null ? undefined : { ends: arm.ends, said, struck: s.standardPrice } }];
    })
  ) as Record<Phase, BarArm>;
  return (
    <OfferBar
      builtAt={now().getTime()}
      arms={arms}
      words={{ scan: copy("landing.submit.label"), interval: copy("price.interval"), endsIn: copy("offer.banner.ends"), units: units(), refused: { refused: copy(REFUSAL_LINE.refused), limited: copy(REFUSAL_LINE.limited) } }}
      refused={p.refused}
      pinned={p.pinned}
    />
  );
}

/** The dark card's clock chips and places line take the text's own colour, so they hold in both themes. */
const DARK_CHIP = "bg-current/15 rounded-box py-2 text-center text-xl font-bold";
const DARK_PLACES = "w-full text-center font-bold";

const darkRefused = (refusal: CheckoutRefusal): React.JSX.Element => (
  <p role="alert" className="font-semibold">
    {copy(REFUSAL_LINE[refusal])}
  </p>
);

/** The report's dark price card (board OfferReport): the sale's name, the price, the clock and the places, Start and the guarantee; the
 *  tiles beside it say what we do; on a phone the pinned dark bar keeps Start in reach. The surface is the page's ink, so it stays dark-on-light in both themes. */
export function PriceCard(p: { startAction: () => Promise<void>; refused?: Refused; taken?: number | null }): React.JSX.Element {
  return (
    <section aria-labelledby="price-card" className="card bg-base-content text-base-100 h-full">
      <div className="card-body gap-3 p-5">
        {phased((arm) => (
          <span className="badge h-auto border-0 bg-(--brand) py-1 font-semibold whitespace-normal text-white">{copy(NAME[arm.phase], slotsOf(arm))}</span>
        ))}
        <h2 id="price-card" className="text-2xl leading-tight font-bold text-balance">
          {copy("offer.work")}
        </h2>
        {phased((arm) => {
          const s = slotsOf(arm);
          return (
            <div className="flex flex-col gap-3">
              {arm.ends === null ? (
                <PlainPrice s={s} />
              ) : (
                <>
                  <SalePrice s={s} />
                  <SaleClock ends={arm.ends} s={s} line={`${copy("offer.locked")} ${copy("offer.ends", s)}`} chip={DARK_CHIP} />
                  {arm.phase === "launch" ? <Places s={s} taken={p.taken} badge={DARK_PLACES} /> : null}
                </>
              )}
              {p.refused === REFUSED_IN_QUERY ? (
                <Suspense fallback={null}>
                  <WhenRefused lines={{ refused: darkRefused("refused"), limited: darkRefused("limited") }} />
                </Suspense>
              ) : p.refused ? (
                darkRefused(p.refused)
              ) : null}
              <form action={p.startAction}>
                <StartButton label={copy("offer.start.priced", s)} className="btn-lg h-auto min-h-12 py-3" submit />
              </form>
              <p className="text-center text-sm">
                <b className="me-1.5">{copy("offer.guarantee.title", s)}</b>
                {copy("offer.guarantee.line")}
              </p>
            </div>
          );
        })}
      </div>
      <StartBar startAction={p.startAction} refused={p.refused} pinned />
    </section>
  );
}

/** One card: the name, then what we do and the price panel; from `lg` side by side, one DOM order at every width. */
export function PricingCard(
  p: {
    startAction?: () => Promise<void>;
    refused?: Refused;
    /** The founder places taken, read on the server; left out, the browser reads them once. */
    taken?: number | null;
    /** The report's first page is drawn, so the free line links to it. */
    firstPage?: boolean;
    /** Whether the card brings the tiles; the report's first screen already draws them. */
    tiles?: boolean;
    /** The page's scan field, linked under Start. */
    scanFirst?: string;
  } = {}
): React.JSX.Element {
  const start = (label: string): React.ReactNode => {
    const button = <StartButton label={label} className="btn-lg h-auto min-h-12 py-3 text-balance" submit={p.startAction !== undefined} />;
    return p.startAction ? <form action={p.startAction}>{button}</form> : button;
  };
  // Word joiners round the dash, so the fee never breaks across lines.
  const agency = { fee: AGENCY_BENCHMARK.fee.replace("–", "\u2060–\u2060"), providers: AGENCY_BENCHMARK.providers, year: AGENCY_BENCHMARK.year };

  return (
    <section className={`card card-border bg-base-100 overflow-hidden ${FLOAT}`}>
      <div className="border-base-300 border-b bg-(--accent-bg) px-5 py-6 md:px-10">
        <h2 className="text-2xl font-bold text-balance md:text-3xl">
          {phased((arm) => copy(NAME[arm.phase], slotsOf(arm)))}
        </h2>
      </div>
      <div className="card-body gap-8 p-5 md:p-10 lg:flex-row lg:items-start lg:gap-12">
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="flex flex-col gap-1">
            <p className="text-2xl font-bold text-balance">{copy("offer.week")}</p>
            <p className="text-base-content/70 font-semibold">{copy("offer.work")}</p>
          </div>
          {p.tiles === false ? null : <Work />}
          <p className="font-semibold">{copy("offer.say")}</p>
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="font-semibold">{copy("offer.agency", agency)}</span>
            <a href={AGENCY_BENCHMARK.url} className="link text-base-content/70 text-sm" target="_blank" rel="noopener">
              {copy("offer.agency.source", agency)}
            </a>
          </p>
          {phased((arm) => (arm.phase === "launch" ? <Bonuses taken={p.taken} /> : null))}
        </div>
        {/* Start Now lands here, so the price and the paying button show together. */}
        <div id="offer" className="min-w-0 shrink-0 scroll-mt-20 lg:w-96">
          {phased((arm) => <Panel arm={arm} start={start(copy("offer.start.priced", slotsOf(arm)))} refused={p.refused} taken={p.taken} firstPage={p.firstPage} scanFirst={p.scanFirst} />)}
        </div>
      </div>
    </section>
  );
}
