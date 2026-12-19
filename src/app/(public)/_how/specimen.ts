// The two example businesses the public pages draw: Harbor Plumbing on How it works and the library, Tidyslot on
// the landing. Values only: what ReachKit itself says is in the copy registry. Every domain ends in `.example`,
// so no stranger's site is ever drawn.
import type { CopyKey } from "@/lib/presentation/copy";

/** A fact the example site states, and the page it came from. */
interface Fact {
  readonly text: string;
  readonly path: string;
}

/** Why a search is kept or skipped, in ReachKit's words. */
interface Search {
  readonly search: string;
  readonly volume: number;
  readonly reason: Extract<CopyKey, `how.reason.${string}`>;
}

const QUOTE: Fact = { text: "Every job starts with a written quote, before any work begins.", path: "/about" };
const LISTENING: Fact = { text: "Harbor Plumbing finds a slab leak with listening equipment before opening any floor.", path: "/slab-leaks" };
const ONE_DAY: Fact = { text: "Most slab leak repairs are finished in one day.", path: "/services" };
const SEARCHES: readonly Search[] = [
  { search: "water heater repair austin", volume: 1300, reason: "how.reason.rival" },
  { search: "drain cleaning austin", volume: 880, reason: "how.reason.fits" },
  { search: "slab leak repair cost austin", volume: 480, reason: "how.reason.gap" },
  { search: "tankless water heater installation austin", volume: 390, reason: "how.reason.gap" },
  { search: "plumbing jokes", volume: 2400, reason: "how.reason.off" },
];

const HARBOR = Object.freeze({
  business: "Harbor Plumbing",
  site: "harborplumbing.example",
  blog: "help.harborplumbing.example",
  buyers: "Austin buyers",
  place: "Austin",
  read: {
    sell: { text: "Plumbing repair, water heaters and drain cleaning for homes", path: "/services" },
    work: QUOTE,
    apart: LISTENING,
    expect: ONE_DAY,
  },
  search: "emergency plumber austin",
  question: "Who’s a good emergency plumber in Austin?",
  answer:
    "For a burst pipe or no hot water, many Austin homeowners call Austin Pipeworks or Capitol Rooter. Both offer call-outs around the clock.",
  /** Who buyers find instead; `ai` where the AI answer mentions them, else they are on Google's first page. */
  rivals: [
    { name: "Austin Pipeworks", ai: true },
    { name: "Capitol Rooter", ai: true },
    { name: "A national plumbing chain", ai: false },
  ],
  searches: SEARCHES,
  /** The week's planned pages from Tuesday, each with why it was chosen. */
  plan: [
    { title: "Emergency plumber in Austin: what to do in the first hour", why: "AI mentions two competitors, not you" },
    { title: "How much does slab leak repair cost in Austin?", why: "buyers search it, no page of yours answers" },
    { title: "Water heater repair in Austin", why: "a competitor wins this search" },
    { title: "Tankless water heater installation in Austin", why: "fits your business, and buyers search it every month" },
  ],
  page: {
    title: "How much does slab leak repair cost in Austin?",
    facts: [LISTENING, QUOTE, ONE_DAY],
    never: "“Austin’s cheapest plumber”",
  },
  /** Live pages by their Monday label; none is also in the plan. */
  live: {
    working: "Drain cleaning in Austin: prices and what’s included",
    climbing: "Burst pipe at night: what to do first",
    too_early: "Why a water heater pops, and when to call",
    not_moving: "Toilet repair in Austin: running, leaking or clogged",
  },
  mail: { live: 12 },
  report: { score: 27, mentioned: 1, asked: 12, missing: 14 },
});

export type Example = typeof HARBOR;

const TIDYSLOT = Object.freeze({
  business: "Tidyslot",
  site: "tidyslot.example",
  buyers: "team leads",
  mentioned: ["bookwell.example", "slotly.example"],
  plan: [{ title: "How to stop double bookings across Outlook and Google" }, { title: "How to cut no-shows with reminders" }],
  mail: { live: 12, planned: 7, why: "your core feature; AI answers link to a competitor for it" },
  report: {
    score: 31,
    missing: 11,
    /** Who buyers pick instead, the leader first. */
    rivals: ["bookwell.example", "slotly.example", "a software review site"],
    /** The first page the report proposes, free. */
    firstPage: "How to stop double bookings across Outlook and Google",
  },
});

export const EXAMPLES = Object.freeze({ plumber: HARBOR, software: TIDYSLOT });

/** The hour a page goes live on every card: the product's default. */
export const LIVE_AT = "09:00";

/** A fixed Monday, so the drawn week's dates never move. */
const WEEK_MONDAY = Date.UTC(2026, 9, 19);

/** Monday to Sunday of the drawn week, as "Mon 19". */
export function weekDays(): readonly string[] {
  return Array.from({ length: 7 }, (_, day) => {
    const date = new Date(WEEK_MONDAY + day * 86_400_000);
    const name = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    return `${name} ${date.getUTCDate()}`;
  });
}

/** The published benchmark the value comparison quotes, shown with its
 *  source: Ahrefs, "SEO Pricing", 439 providers polled, updated 2024-08-15. */
export const AGENCY_BENCHMARK = Object.freeze({
  fee: "$501–$1,000",
  /** The same fee on the cost chart's scale, in dollars a month. */
  low: 501,
  high: 1000,
  providers: 439,
  year: 2024,
  url: "https://ahrefs.com/blog/seo-pricing/",
});
