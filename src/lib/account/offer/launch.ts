// The launch offer's one clock rule and its printed figures, for the server and the browser alike; it imports no database.
import {
  FOUNDING_ENDS_AT,
  GUARANTEE_DAYS,
  KICKSTART_ENDS_AT,
  KICKSTART_PRICE_EUR_CENTS,
  LIST_PRICE_EUR_CENTS,
  OFFER_CALL_MINUTES,
  OFFER_PLACES,
  PRICE_EUR_CENTS,
} from "@/lib/config/constants";

const DAY_MS = 86_400_000;
/** The day count starts this many days before a sale's end. */
const COUNT_DAYS = 14;
/** The places left are said once this many are taken; below it, "for the first {places}". */
const PLACES_SAID_FROM = 5;

/** The two sales in order, each with its copy name; the standing price follows the last. */
const SALES = [
  { phase: "launch", name: "offer.name.launch", cents: PRICE_EUR_CENTS, ends: Date.parse(FOUNDING_ENDS_AT) },
  { phase: "kickstart", name: "offer.name.kickstart", cents: KICKSTART_PRICE_EUR_CENTS, ends: Date.parse(KICKSTART_ENDS_AT) },
] as const;
const [LAUNCH, KICKSTART] = SALES;

export type Phase = (typeof SALES)[number]["phase"] | "standing";

/** The phase at `at` as fixed UTC instants, with its sale: the open one, or the last once all have ended. */
export function phaseAt(at: Date): { phase: Phase; sale: (typeof SALES)[number]; nextCents: number } {
  if (at.getTime() < LAUNCH.ends) return { phase: LAUNCH.phase, sale: LAUNCH, nextCents: KICKSTART.cents };
  return { phase: at.getTime() < KICKSTART.ends ? KICKSTART.phase : "standing", sale: KICKSTART, nextCents: LIST_PRICE_EUR_CENTS };
}

/** `days` is whole days left to `ends`, rounded up, and only meaningful before it. */
export type LaunchState = { arm: "before" | "count" | "after"; days: number; ends: number };

/** Counted to the sale's end as one fixed moment, never the reader's local date; the browser passes the served sale's end. */
export function launchState(at: Date, ends: number = phaseAt(at).sale.ends): LaunchState {
  const days = Math.ceil((ends - at.getTime()) / DAY_MS);
  if (days <= 0) return { arm: "after", days: 0, ends };
  return { arm: days > COUNT_DAYS ? "before" : "count", days, ends };
}

/** The monthly price of a subscription whose checkout starts at `at`. */
export function priceCentsAt(at: Date): number {
  const { phase, sale } = phaseAt(at);
  return phase === "standing" ? LIST_PRICE_EUR_CENTS : sale.cents;
}

/** A whole-euro amount as printed: "€49". */
export const euros = (cents: number): string => `€${cents / 100}`;

const utc = (ms: number, year: boolean): string =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

/** Every figure the offer's strings take through their slots at `at`: the sale's, with `listPrice` the price after it. */
export function offerSlots(at: Date) {
  const { sale, nextCents } = phaseAt(at);
  return {
    price: euros(sale.cents),
    listPrice: euros(nextCents),
    /** The sale's last UTC day: "31 Dec". */
    endsOn: utc(sale.ends - 1, false),
    endsOnFull: utc(sale.ends - 1, true),
    listFrom: utc(sale.ends, true),
    guaranteeDays: String(GUARANTEE_DAYS),
    yearSaving: euros(12 * (LIST_PRICE_EUR_CENTS - sale.cents)),
    places: String(OFFER_PLACES),
    callMinutes: String(OFFER_CALL_MINUTES),
  };
}

/** The whole ladder as fixed figures, for text that must hold in every phase and never reads a clock. */
export const LADDER_SLOTS = Object.freeze({
  launchPrice: euros(LAUNCH.cents),
  launchEnds: utc(LAUNCH.ends - 1, true),
  kickstartPrice: euros(KICKSTART.cents),
  kickstartFrom: utc(LAUNCH.ends, true),
  kickstartEnds: utc(KICKSTART.ends - 1, true),
  standingPrice: euros(LIST_PRICE_EUR_CENTS),
  standingFrom: utc(KICKSTART.ends, true),
  guaranteeDays: String(GUARANTEE_DAYS),
});

/** The price a checkout started at `at` is sold, as printed. */
export const priceAt = (at: Date): string => euros(priceCentsAt(at));

/** The slot a server-composed count string leaves for the reader's own day count. */
export const DAYS_SLOT = "{days}";
/** The slot a server-composed string leaves for the founder places still open. */
export const LEFT_SLOT = "{left}";

/** The arm to draw: `last` is the final day, where "1 days" would otherwise be printed. */
export function armOf(state: LaunchState): "before" | "count" | "last" | "after" {
  return state.arm === "count" && state.days <= 1 ? "last" : state.arm;
}

/** What the founder places say: `first` below the count's start or where it was not read, never a guessed number. */
export function placesSaid(taken: number | null): { kind: "first" } | { kind: "left"; left: number } | { kind: "gone" } {
  if (taken === null || taken < PLACES_SAID_FROM) return { kind: "first" };
  return taken >= OFFER_PLACES ? { kind: "gone" } : { kind: "left", left: OFFER_PLACES - taken };
}
