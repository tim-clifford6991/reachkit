// The launch offer's one clock rule and its printed figures, for the server and the browser alike; it imports no database.
import { GUARANTEE_DAYS, LAUNCH_ENDS_AT, LIST_PRICE_EUR_CENTS, PRICE_EUR_CENTS } from "@/lib/config/constants";

const DAY_MS = 86_400_000;
const END_MS = Date.parse(LAUNCH_ENDS_AT);
/** The last week starts this many days before the end. */
const LAST_WEEK_DAYS = 7;

/** `days` is whole days left, rounded up, and only meaningful before the end. */
export type LaunchState = { arm: "before" | "lastWeek" | "after"; days: number };

/** Decided against the end as one fixed moment, never the reader's local date. */
export function launchState(at: Date): LaunchState {
  const days = Math.ceil((END_MS - at.getTime()) / DAY_MS);
  if (days <= 0) return { arm: "after", days: 0 };
  return { arm: days > LAST_WEEK_DAYS ? "before" : "lastWeek", days };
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
});

/** The price a checkout started at `at` is sold, as printed. */
export const priceAt = (at: Date): string => euros(priceCentsAt(at));

/** The slot a server-composed last-week string leaves for the reader's own day count. */
export const DAYS_SLOT = "{days}";

/** The arm to draw: `last` is the final day, where "1 days" would otherwise be printed. */
export function armOf(state: LaunchState): "before" | "lastWeek" | "last" | "after" {
  return state.arm === "lastWeek" && state.days <= 1 ? "last" : state.arm;
}
