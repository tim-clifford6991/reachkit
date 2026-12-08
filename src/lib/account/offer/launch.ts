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

/** A sale's last hours: its clock's chips turn white and its line says so. */
export const LAST_HOURS_MS = 72 * 3_600_000;

/** The two sales in order, each with its copy name; the standing price follows the last. */
export const SALES = [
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

export type LaunchState = { arm: "before" | "after"; ends: number };

/** Counted to the sale's end as one fixed moment, never the reader's local date; the browser passes the served sale's end. */
export function launchState(at: Date, ends: number = phaseAt(at).sale.ends): LaunchState {
  return { arm: at.getTime() < ends ? "before" : "after", ends };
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
    standardPrice: euros(LIST_PRICE_EUR_CENTS),
    percentOff: String(Math.round(100 - (100 * sale.cents) / LIST_PRICE_EUR_CENTS)),
    /** The next sale's last UTC day, where one follows this one. */
    nextEndsOn: sale === LAUNCH ? utc(KICKSTART.ends - 1, false) : "",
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

/** The slot a server-composed string leaves for the founder places still open. */
export const LEFT_SLOT = "{left}";

/** What the founder places say: the places left, or `gone`; `null` where the count was not read, never a guessed number. */
export function placesSaid(taken: number | null): { kind: "left"; left: number } | { kind: "gone" } | null {
  if (taken === null) return null;
  return taken >= OFFER_PLACES ? { kind: "gone" } : { kind: "left", left: OFFER_PLACES - taken };
}
