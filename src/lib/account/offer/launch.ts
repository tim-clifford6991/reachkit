// The launch offer's one clock rule and its printed figures, for the server and the browser alike; it imports no database.
import { GUARANTEE_DAYS, LAUNCH_ENDS_AT, LIST_PRICE_EUR_CENTS, OFFER_CALL_MINUTES, OFFER_PLACES, PRICE_EUR_CENTS } from "@/lib/config/constants";

const DAY_MS = 86_400_000;
const END_MS = Date.parse(LAUNCH_ENDS_AT);
/** The day count starts this many days before the end. */
const COUNT_DAYS = 14;
/** The places left are said once this many are taken; below it, "for the first {places}". */
const PLACES_SAID_FROM = 5;

/** `days` is whole days left, rounded up, and only meaningful before the end. */
export type LaunchState = { arm: "before" | "count" | "after"; days: number };

/** Decided against the end as one fixed moment, never the reader's local date. */
export function launchState(at: Date): LaunchState {
  const days = Math.ceil((END_MS - at.getTime()) / DAY_MS);
  if (days <= 0) return { arm: "after", days: 0 };
  return { arm: days > COUNT_DAYS ? "before" : "count", days };
}

/** The monthly price of a subscription whose checkout starts at `at`. */
export function priceCentsAt(at: Date): number {
  return at.getTime() < END_MS ? PRICE_EUR_CENTS : LIST_PRICE_EUR_CENTS;
}

/** A whole-euro amount as printed: "€49". */
export const euros = (cents: number): string => `€${cents / 100}`;

const utc = (ms: number, year: boolean): string =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

/** Every figure the offer's strings take through their slots; no copy key types one. */
export const LAUNCH_SLOTS = Object.freeze({
  price: euros(PRICE_EUR_CENTS),
  listPrice: euros(LIST_PRICE_EUR_CENTS),
  /** The launch's last UTC day: "15 Jan". */
  endsOn: utc(END_MS - 1, false),
  endsOnFull: utc(END_MS - 1, true),
  listFrom: utc(END_MS, true),
  guaranteeDays: String(GUARANTEE_DAYS),
  saving: euros(LIST_PRICE_EUR_CENTS - PRICE_EUR_CENTS),
  yearSaving: euros(12 * (LIST_PRICE_EUR_CENTS - PRICE_EUR_CENTS)),
  places: String(OFFER_PLACES),
  callMinutes: String(OFFER_CALL_MINUTES),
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
