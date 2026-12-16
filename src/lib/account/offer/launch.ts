// The launch offer's one clock rule and its printed figures, for the server and the browser alike; it imports no database.
import {
  FOUNDING_ENDS_AT,
  GUARANTEE_DAYS,
  LIST_PRICE_EUR_CENTS,
  OFFER_CALL_MINUTES,
  OFFER_PLACES,
  PRICE_EUR_CENTS,
} from "@/lib/config/constants";

/** A sale's last hours: its clock's chips turn white and its line says so. */
export const LAST_HOURS_MS = 72 * 3_600_000;

/** The one sale, with its copy name; the standing price follows it. */
export const SALES = [{ phase: "launch", name: "offer.name.launch", cents: PRICE_EUR_CENTS, ends: Date.parse(FOUNDING_ENDS_AT) }] as const;
const [LAUNCH] = SALES;

export type Phase = "launch" | "standing";

/** The phase at `at` as one fixed UTC instant; checkout, every surface and every mail read this rule. */
export function phaseAt(at: Date): { phase: Phase; sale: (typeof SALES)[number] } {
  return { phase: at.getTime() < LAUNCH.ends ? LAUNCH.phase : "standing", sale: LAUNCH };
}

export type LaunchState = { arm: "before" | "after"; ends: number };

/** Counted to the sale's end as one fixed moment, never the reader's local date; the browser passes the served sale's end. */
export function launchState(at: Date, ends: number = phaseAt(at).sale.ends): LaunchState {
  return { arm: at.getTime() < ends ? "before" : "after", ends };
}

/** Days, hours, minutes and seconds from the UTC second `second` to `ends`, never below zero; the web clock and the mail clock both count by it. */
export function clockParts(ends: number, second: number): readonly [number, number, number, number] {
  const left = Math.max(0, Math.floor(ends / 1000) - second);
  return [Math.floor(left / 86_400), Math.floor(left / 3_600) % 24, Math.floor(left / 60) % 60, left % 60];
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
  const { sale } = phaseAt(at);
  return {
    price: euros(sale.cents),
    listPrice: euros(LIST_PRICE_EUR_CENTS),
    /** The sale's last UTC day: "31 Dec". */
    endsOn: utc(sale.ends - 1, false),
    endsOnFull: utc(sale.ends - 1, true),
    guaranteeDays: String(GUARANTEE_DAYS),
    saving: euros(LIST_PRICE_EUR_CENTS - sale.cents),
    yearSaving: euros(12 * (LIST_PRICE_EUR_CENTS - sale.cents)),
    standardPrice: euros(LIST_PRICE_EUR_CENTS),
    percentOff: String(Math.round(100 - (100 * sale.cents) / LIST_PRICE_EUR_CENTS)),
    places: String(OFFER_PLACES),
    callMinutes: String(OFFER_CALL_MINUTES),
  };
}

/** Both prices as fixed figures, for text that must hold in every phase and never reads a clock. */
export const LADDER_SLOTS = Object.freeze({
  launchPrice: euros(LAUNCH.cents),
  launchEnds: utc(LAUNCH.ends - 1, true),
  standingPrice: euros(LIST_PRICE_EUR_CENTS),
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
