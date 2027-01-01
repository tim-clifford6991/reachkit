// src/lib/config/constants/opportunities.ts — choosing topics, the week's plan and when a page is improved or rested. Imports nothing.

/** SPEC §7: the index of the pages a site already has. `INVENTORY_MAX` caps the crawled main-site pages it holds, the site profile's hundred. */
export const KNOWN_CONTENT = Object.freeze({
  /** A page of the site carries a finished page from here: this share of its five-word runs stands in the page's own text.
   *  Half allows for an edited copy; two pages of one site on near subjects share at most 14 in a hundred. */
  CARRIED_MIN: 0.5,
  HEADINGS_COMPARED: 12,
  INVENTORY_MAX: 100,
  /** How many related known pages the writer is offered, nearest first: it links the ones a sentence helps with. */
  LINKS_MAX: 12,
} as const);

/** SPEC §7: the one depth number. Each weekly pass commits the next `days`
 *  pages, one a day, and `spares` more the daily job takes when a day's page
 *  cannot be written. Supply is counted, and refilled at 0¢, up to their sum. */
export const WEEK_PLAN = Object.freeze({ days: 7, spares: 3 } as const);

/** SPEC §7 *The week is committed on Monday*: the commit reads the research of its `rowsMax` best-ranked rows, `batch`
 *  rows a job step, and a row is researched with room to spare only `margin` past its type's pass mark on its results
 *  and its questions. */
export const WEEK_RESEARCH = Object.freeze({ margin: 1, rowsMax: 20, batch: 5 } as const);

// One a day caps a week at the plan's 7, so the Terms' "up to 7 a week" holds by construction.
export const RATE_LIMITS = Object.freeze({ publishesPerDay: 1 } as const);

// The free report and the market chain. None of these is a customer-visible string.
export const SELECTION = Object.freeze({                    // BUILD §6.7 step 3
  volumeFloorPerMonth: 50,
  /** SPEC §6 thin markets: the floor steps a pass short of twelve questions
   *  walks down, only as far as it needs. The first step is
   *  `volumeFloorPerMonth`; the last is never below 10. */
  volumeSteps: Object.freeze([50, 20, 10] as const),
  /** SPEC §6 thin markets: at most this many extra `keyword_suggestions`
   *  purchases per pass, inside that pass's own cap — the free scan's too. */
  maxExtraSeeds: 3,
  /** SPEC §2: the free scan's ladder keeps buying seeds while it holds fewer
   *  questions than this and its purse still affords one, so one SERP that
   *  times out cannot leave the whole report with no score. */
  freeLadderMinQuestions: 4,
  intentWeights: Object.freeze({ decision: 3, solution: 3, problem: 2, informational: 1 } as const),
  maxRivalBrand: 3, maxHowTo: 2,
  /** SPEC §6 right-sizing: while the site's demand ceiling sits at its
   *  cold-start floor, a specific search of at least `longTailWords` content
   *  words scores `longTailWeight` × its intent score, so long-tail searches
   *  carrying the profile's words lead the twelve. Owner-correctable
   *  defaults. */
  longTailWords: 3, longTailWeight: 2,
  /** SPEC §6: the most of the twelve that are the market's own searched terms, most searched first;
   * the other places go to the searches its seeds and pool yield, by score. A drafted default the
   * owner may correct. */
  maxMarketTerms: 6,
  /** The fewest of the twelve that are how-to or informational searches. */
  minAnswering: 4,
} as const);

/** SPEC §6 *The week's topics are one judgement*: `gate`: a fit below it is held, never supply. `gathered`: the most new
 *  topics one pass writes down. `shown`: the most topics the call is shown, `detailed` of them given a title, a reader and
 *  what they add, which covers the rows whose research the commit reads. `live` and `own` bound the pages of the site it is
 *  shown, `opening` the characters of a live page's first lines, `missing` the searches it may ask for. */
export const TOPIC_JUDGE = Object.freeze({
  gate: 1, gathered: 60, shown: 100, detailed: 20, live: 60, own: 60, opening: 160, missing: 12,
} as const);

/** The longest search the volume vendor prices; one longer refuses its whole request. */
export const PRICED_SEARCH = Object.freeze({ chars: 80, words: 10 } as const);

/** SPEC §6 *Topics from what buyers were seen asking*: the most "People also ask" questions and
 * related searches one pass proposes (inside `TOPIC_JUDGE.gathered`),
 * and how old a stored SERP may be. */
export const ASKED_TOPICS = Object.freeze({
  max: 24, maxAgeDays: 30,
} as const);

// Opportunities, supply and verdicts

export const PLAN_DEPTH = WEEK_PLAN.days + WEEK_PLAN.spares;
export const SUPPLY_SHORT_BELOW = WEEK_PLAN.days;
/** A page's window: a gain counts inside it, and a page whose best place is
 *  this old with no AI link is not moving (SPEC §6). */
export const TOO_EARLY_WEEKS = 8 as const;
export const CLIMB_PLACES = 10 as const;                     // SPEC §6

// ── Opportunities — BUILD §7
/** §7's Write trigger: "Rival top-20 for a query ≥10/mo; customer absent".
 *  The floor below which a search is not worth a page of its own. Distinct
 *  from `SELECTION.volumeFloorPerMonth` (50), which is §6.7's floor for
 *  admitting a search into the *twelve* — two floors, stated independently by
 *  the spec, and neither derived from the other. */
export const WRITE_VOLUME_FLOOR_PER_MONTH = 10 as const;      // §7

/** SPEC §7: "A topic stopped twice, or skipped by the founder, rests for 28 days." */
export const TOPIC_REST_DAYS = 28 as const;                   // §7

/** SPEC §7: a hosted page its customer stops can be put back for 7 days; its
 *  topic is dropped for good. */
export const TAKE_DOWN = Object.freeze({
  PUT_BACK_DAYS: 7,
} as const);                                                   // §7

/** Autopilot publishes one page every `cadenceDays`, and a site that has gone
 *  `stallFactor` times that with no page delivered is told to the owner, on
 *  that day and every such span after it until one is. */
export const AUTOPILOT_STALL = Object.freeze({ cadenceDays: 1, stallFactor: 2, firstPageHours: 2 } as const); // §7

/** Two searches whose stored top tens share this many page addresses are asked as one tracked prompt. */
export const SAME_TOPIC_SHARED_ADDRESSES = 4 as const;

/** SPEC §6: a page younger than this is never the target of a refresh. */
export const REFRESH_MIN_AGE_DAYS = 30 as const;               // §6

/** What a brief and the supply checks read of the site's own pages. The week itself keeps no mix:
 * it takes the highest-value topics. */
export const CONTENT_MIX = Object.freeze({
  /** How many of the site's own published and planned pages a brief is
   *  handed, newest first. */
  BRIEF_PAGES_MAX: 100,
});                                                            // §7

/** The deepest place a page's verdict counts, and Google's first page. */
export const TRACKED_DEPTH = 20;
export const FIRST_PAGE_PLACES = 10;

/** The searches a page earns on that its stored reading keeps, the impressions over the window a new section on one needs. */
export const EARNING = Object.freeze({ kept: 20, offered: { impressions: 5 } } as const);

/** A page fell where its last full week in Google, ending `filling` days before the reading, is under `share` of a weekly average of `weekly` impressions or more. */
export const FELL = Object.freeze({ filling: 3, weekly: 20, share: 0.5 } as const);

/** The most other searches a page's reading keeps. */
export const VARIANTS_MAX = 3;

/** Two independent reports dated within 14 days, and an event cut at a word to 60 characters. */
export const HOT = Object.freeze({ sources: 2, days: 14, eventChars: 60 });

/** A page on an event this many days old or younger takes the week's first dates. */
export const TIMELY_DAYS = 14;

/** How old a stored SERP may be to say anything of its search. */
export const TOP_TEN_MAX_AGE_DAYS = 30;

/** The thresholds of an offering results page. */
export const OFFERING_TOP_TEN = Object.freeze({
  /** Fewer organic results than this say nothing. */
  minRows: 6,
  /** More job pages than this make it a job seeker's search. */
  maxJobs: 2,
  /** Providers' own pages, and more of them than articles. */
  minProviders: 4,
  /** Beside a local pack, at most this many articles. */
  maxArticlesBesidePack: 3,
});

/** The share of the search's topic words a prompt must hold, and the fewest
 *  it must share, to be the prompt a page is for (drafted defaults; the
 *  owner may correct them). */
export const INTENT_MATCH = Object.freeze({ share: 0.4, words: 2 });

/** The quarterly change in searches, in percent, from which a search is rising. */
export const RISING_QUARTERLY_PCT = 30;
