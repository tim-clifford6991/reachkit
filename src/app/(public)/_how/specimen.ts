// The unnamed plumber the public pages draw as an example. Values only: what ReachKit itself says is in the copy registry.
// Competitors stay unnamed too, so no reader takes one for a real business.
import type { CopyKey } from "@/lib/presentation/copy";
import { DAY_MS } from "@/lib/scan/weekly/week";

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
const LISTENING: Fact = { text: "We find a slab leak with listening equipment before opening any floor.", path: "/slab-leaks" };
const ONE_DAY: Fact = { text: "Most slab leak repairs are finished in one day.", path: "/services" };
const SEARCHES: readonly Search[] = [
  { search: "water heater repair austin", volume: 1300, reason: "how.reason.rival" },
  { search: "drain cleaning austin", volume: 880, reason: "how.reason.fits" },
  { search: "slab leak repair cost austin", volume: 480, reason: "how.reason.gap" },
  { search: "tankless water heater installation austin", volume: 390, reason: "how.reason.gap" },
  { search: "plumbing jokes", volume: 2400, reason: "how.reason.off" },
];

const PLUMBER = Object.freeze({
  business: "Your business",
  site: "yourdomain.com",
  blog: "blog.yourdomain.com",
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
    "For a burst pipe or no hot water, many Austin homeowners call Competitor A or Competitor B. Both offer call-outs around the clock.",
  /** Who buyers find instead; `ai` where the AI answer mentions them, else they are on Google's first page. */
  rivals: [
    { name: "Competitor A", ai: true },
    { name: "Competitor B", ai: true },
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
  /** Its homepage's parts that no fact above holds; the phone is a number reserved for examples. */
  home: {
    phone: "(512) 555-0100",
    area: "Austin and nearby",
    hours: "Monday to Friday 7:00–17:00",
    offers: ["Plumbing repair", "Water heaters", "Drain cleaning"],
  },
  /** Names it could buy, in whole euros: the first year, then each later one. Read at Vercel on 2027-01-02. */
  names: [
    { name: "yourbusiness.com", first: 23, later: 23 },
    { name: "yourbusiness-austin.com", first: 23, later: 23 },
    { name: "yourbusiness.shop", first: 6, later: 72 },
  ],
});

/** An invented cafe's finished page; `.example` can be no one's address. */
const CAFE = Object.freeze({
  site: "harbourlanecafe.example",
  title: "Gluten-Free Breakfast in Leeds, Every Day Until 2 pm",
  lead: "Harbour Lane Cafe in Leeds serves gluten-free breakfasts from £7.50, every day until 2 pm.",
  heading: "What can I order?",
  text: "The full gluten-free breakfast is £11. Porridge with fruit is £7.50, and both can be made vegan.",
  path: "/menu",
});

export const EXAMPLES = Object.freeze({ plumber: PLUMBER, cafe: CAFE });

/** The hour a page goes live on every card: the product's default. */
export const LIVE_AT = "09:00";

/** A fixed Monday, so the drawn week's dates never move. */
const WEEK_MONDAY = Date.UTC(2026, 9, 19);

/** Monday to Sunday of the drawn week, as "Mon 19". */
export function weekDays(): readonly string[] {
  return Array.from({ length: 7 }, (_, day) => {
    const date = new Date(WEEK_MONDAY + day * DAY_MS);
    const name = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    return `${name} ${date.getUTCDate()}`;
  });
}

/** The published benchmark the value comparison quotes, shown with its
 *  source: Ahrefs, "SEO Pricing", 439 providers polled, updated 2024-08-15. */
export const AGENCY_BENCHMARK = Object.freeze({
  /** Word joiners round the dash, so the figure never breaks across lines. */
  fee: "US$501\u2060–\u20601,000",
  providers: 439,
  year: 2024,
  url: "https://ahrefs.com/blog/seo-pricing/",
});
