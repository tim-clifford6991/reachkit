// src/lib/config/constants/opportunities.ts — choosing topics, the week's plan and when a page is improved or rested. Imports nothing.

/**
 * SPEC §7 — "Known content". The pins the net-new rule reads, and the one
 * threshold that decides whether a topic is a repeat.
 *
 * `COVERED_MIN` — how alike a planned page's topic and a page the site
 * already has must be before the planned page is a repeat of it. The
 * measure is `known-content/similarity.ts`'s trigram-set Jaccard, the one
 * `pg_trgm` defines, and **0.6 is where two populations separate.** Scored
 * over realistic pairs (the table is
 * `tests/known-content/similarity.test.ts`, which fails if the gap closes):
 *
 *   the same page reworded                                       0.92
 *   the same topic in the customer's own words                   0.64
 *   the same words in another order                              0.76
 *   a singular against its plural                                0.84
 *   ── 0.6 ──────────────────────────────────────────────────────────
 *   a different topic sharing a phrase ("price a retainer"
 *     against "price a project")                                 0.50
 *   one word apart ("SEO for agencies" / "for accountants")      0.32
 *   a different topic sharing words                              0.22
 *
 * Above the line every pair is the same page written twice; below it, the
 * closest pair is two pages a reader would want both of. It is deliberately
 * the *lower* edge of the true-repeat band rather than the midpoint: the
 * cost of the two mistakes is not symmetric where the destination can
 * publish an update — a wrong match becomes an update of a page the site
 * already has, while a missed one becomes the second page on one topic,
 * which is the thing this rule exists to prevent.
 *
 * `HEADINGS_COMPARED` bounds how many of a page's own headings are scored
 * against a topic. A long page has dozens; the first few are what it is
 * about, and the rest are its detail.
 *
 * `INVENTORY_MAX` caps the crawled main-site pages the index holds — the
 * site profile's hundred.
 */
export const KNOWN_CONTENT = Object.freeze({
  COVERED_MIN: 0.6,
  /** A live page of ours answers a row's question at the commit from here, by its title or answer-box question. */
  LIVE_TWIN_MIN: 0.55,
  /** A page of the site carries a finished page from here: this share of its five-word runs stands in the page's own text.
   *  Half allows for an edited copy; two pages of one site on near subjects share at most 14 in a hundred. */
  CARRIED_MIN: 0.5,
  HEADINGS_COMPARED: 12,
  INVENTORY_MAX: 100,
  /** How many rows the database's own narrowing hands back for one topic.
   *  It is a shortlist, not a page of results: past the first handful the
   *  rows share neither a word nor a spelling with the topic, and the
   *  closest of them is what the caller wants. */
  NEAR_ROWS: 25,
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

/** SPEC §6 *Where topics come from*: how many buyer searches a
 *  pass asks the small tier to write, how many of them must be problems or
 *  how-tos, how many a task the buyer does, the words one is asked to run to (a longer one is kept), how many
 *  of the site's own problems, services and answered topics the call is
 *  shown. */
export const BUYER_SEARCHES = Object.freeze({
  max: 16, minProblems: 6, minTasks: 2, minWords: 2, aimWords: 6, coveredMax: 60,
} as const);

/** The kinds of buyer one pass asks about, the searches kept of each, and the most cents one call reserves: 0.8 to 0.9
 *  measured, 0.4 to 0.7 billed. */
export const BUYER_KINDS = Object.freeze({ max: 3, searches: 3, callC: 1.2 } as const);

/** SPEC §6 *Topics by business fit*: `gate`: below it a target is `low_fit`
 *  and never supply. `top`: the top fit, which ranks and gates nothing.
 *  `titled`: how many of the top fit the one call also words titles for, as
 *  the week's own title call words the rest. `maxCandidates` bounds the call. */
export const TOPIC_FIT = Object.freeze({
  gate: 1, top: 3, titled: 20, maxCandidates: 80,
  placedCandidates: 40, // One call's for a business of one place, whose longer answer for 80 would be cut off.
} as const);

/** *Ranked by points*: a topic ranks behind one whose subject fewer pages of the week and of the last `recentPages`,
 *  one a day, are about. One pass names the subject of at most `namedRows` rows it does not score. */
export const SUBJECT = Object.freeze({ recentPages: 28, namedRows: 60 } as const);

/** SPEC §6 *Topics from what buyers were seen asking*: the most "People also ask" questions and
 * related searches one pass proposes (inside `TOPIC_FIT.maxCandidates`),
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

/** SPEC §6 (*One URL per question*): two searches whose stored top tens
 *  share this many page addresses are one topic unless judged apart, and a
 *  pass asks that of at most `SAME_TOPIC_HINTS` pairs, ~15 tokens each. */
export const SAME_TOPIC_SHARED_ADDRESSES = 4 as const;        // §6
export const SAME_TOPIC_HINTS = 40 as const;

/** SPEC §6: a page younger than this is never the target of a refresh. */
export const REFRESH_MIN_AGE_DAYS = 30 as const;               // §6

/** What a brief and the supply checks read of the site's own pages. The week itself keeps no mix:
 * it takes the highest-value topics. */
export const CONTENT_MIX = Object.freeze({
  /** How many of the site's own published and planned pages a brief is
   *  handed, newest first. */
  BRIEF_PAGES_MAX: 100,
});                                                            // §7

/** How many live pages of one subject or content type judged *Not moving*, with none *Working*, rank new topics of it lower. */
export const KIND_NOT_WORKING_AT = 2 as const;                 // §6

/** §7's Improve trigger: "Customer ranks 4–30, page thin". The band is
 *  inclusive at both ends. The bought SERP is a top ten (`transport.ts` fixes
 *  depth 10), so only 4–10 is observable; the band is stated as the spec
 *  states it, so widening what is bought needs no edit here. */
export const IMPROVE_POSITION_BAND = Object.freeze({ min: 4, max: 30 } as const); // §7

/** SPEC §6: a live page is close to being quoted where it ranks inside this band for its target,
 * inclusive, or an answer to a tracked prompt cited it inside `ANSWER_RATE_WEEKS`. Its update has
 * first claim on a day. A search Google shows it for that is its own question counts with
 * `impressions` over 28 days. */
export const CLOSE_PAGE_POSITION_BAND = Object.freeze({ min: 4, max: 20, impressions: 20 } as const); // §6

/** What "page thin" means, in the unit the parser measures
 *  (`OnPageFacts.visibleChars`). Chosen: §7 states the trigger and no number.
 *  1800 visible characters is roughly 300 words at ~6 characters a word
 *  including spaces, the length below which a page answering a commercial
 *  search has said too little to rank for it. Nothing stored depends on it,
 *  since the shortfall row records the measured count itself and not the
 *  comparison. */
export const THIN_PAGE_VISIBLE_CHARS = 1800 as const;         // §7

/** The deepest place a page's verdict counts, and Google's first page. */
export const TRACKED_DEPTH = 20;
export const FIRST_PAGE_PLACES = 10;

/** The searches a page earns on that its stored reading keeps, the impressions over the window a new section on one needs, and the places a live page is shown at that join a search to it. */
export const EARNING = Object.freeze({ kept: 20, offered: { max: 30, impressions: 5 } } as const);

/** A page fell where its last full week in Google, ending `filling` days before the reading, is under `share` of a weekly average of `weekly` impressions or more. */
export const FELL = Object.freeze({ filling: 3, weekly: 20, share: 0.5 } as const);

/** The most other searches a page's reading keeps. */
export const VARIANTS_MAX = 3;

/** Two independent reports dated within 14 days, and an event cut at a word to 60 characters. */
export const HOT = Object.freeze({ sources: 2, days: 14, eventChars: 60 });

/** An event first reported within 7 days, then within 14. */
export const TIMELY = Object.freeze({ week: 4, fortnight: 2 });

/** How many held rows one pass's judgement may also score. */
export const HELD_ROWS_JUDGED = 20;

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

/** The points each part is worth ("all as recommended"). A part that does not apply is not stored. */
export const POINTS = Object.freeze({
  topFit: 1,
  /** A point for each of these monthly volumes a measured search reaches; one only seen asked keeps `asked`. */
  demand: { steps: [WRITE_VOLUME_FLOOR_PER_MONTH, 100, 1000], asked: 1 },
  rising: 2,
  /** One too big for the site loses `alone`, or, where buyers search or ask for it, whatever its demand is over `keeps`. */
  outsized: { alone: -1, keeps: 1 },
  noFootprint: -2,
  works: 1,
  notWorkingHere: -1,
});

/** The quarterly change in searches, in percent, from which a search is rising. */
export const RISING_QUARTERLY_PCT = 30;
