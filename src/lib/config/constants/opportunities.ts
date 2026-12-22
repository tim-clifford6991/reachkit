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
  HEADINGS_COMPARED: 12,
  INVENTORY_MAX: 100,
  /** How many rows the database's own narrowing hands back for one topic.
   *  It is a shortlist, not a page of results: past the first handful the
   *  rows share neither a word nor a spelling with the topic, and the
   *  closest of them is what the caller wants. */
  NEAR_ROWS: 25,
  /** How many of them are named to the writer as topics the site already
   *  covers. A list of everything the site has is not a list a model can
   *  use; the pages worth naming are the ones near this one's topic. */
  PROMPT_PAGES_MAX: 8,
  /** How many known pages a new page may link to. The same bound and the
   *  same reason as `CROSS_LINKS.CLUSTER_PAGES_MAX`: a page links to what
   *  helps the reader, and a list of every page the site has is an index,
   *  not a link. */
  LINKS_MAX: 5,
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
  /** SPEC §6 (D65): the most of the twelve that are the market's own searched
   *  terms, most searched first; the other places go to the searches its
   *  seeds and pool yield, by score. A drafted default the owner may correct. */
  maxMarketTerms: 6,
  /** The fewest of the twelve that are searches the site has not measured in
   *  the last `freshWeeks` weeks, where the market holds them, and the fewest
   *  that are how-to or informational searches — the answer pages D52's cap
   *  does not hold back. Drafted; the owner may correct them. */
  minFresh: 4, freshWeeks: 4, minAnswering: 4,
} as const);

/** SPEC §6 *Write targets in the buyer's words*: how many buyer searches a
 *  pass asks the small tier to write, how many of them must be problems or
 *  how-tos, the words one may run to, and how many proposals one "would a
 *  buyer search this?" check reads. */
export const BUYER_SEARCHES = Object.freeze({
  max: 16, minProblems: 6, minWords: 2, maxWords: 10, maxChecked: 60,
} as const);

/** SPEC §6 *Topics by business fit*: `gate`: below it a target is `low_fit`
 *  and never supply. `top`: the top fit, which ranks and gates nothing.
 *  `topShare`: the most of one pass's candidates that may hold the top fit —
 *  "under about 25%" — and `topMin` the floor of that count on a small set.
 *  `maxCandidates` bounds the one call. */
export const TOPIC_FIT = Object.freeze({
  gate: 1, top: 3, topShare: 0.25, topMin: 3, maxCandidates: 80,
} as const);

/** SPEC §6 *Topics from what buyers were seen asking*: the most "People also
 *  ask" questions and related searches one pass proposes (inside
 *  `TOPIC_FIT.maxCandidates`), the words one may run to, and how old a stored
 *  SERP may be. Drafted; the owner may correct them. */
export const ASKED_TOPICS = Object.freeze({
  max: 24, maxWords: 12, maxAgeDays: 30,
} as const);

// Opportunities, supply and verdicts
export const EFFORT_BY_TYPE = Object.freeze({
  answerable_page: 0.2, expand_page: 0.3, refresh_page: 0.3,
  answer_page: 0.5, keyword_page: 0.5, comparison_page: 0.6, format_page: 0.7,
  // SPEC §0's Earn answer is "a first-party citable asset on the customer's
  // own domain" — the most work of any page the engine proposes.
  listed_page: 0.7,
} as const);                                                 // `unblock` is unranked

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

/** SPEC §7 (D26): "A topic stopped twice, or skipped by the founder, rests
 *  for 28 days." */
export const TOPIC_REST_DAYS = 28 as const;                   // §7

/** SPEC §7: a hosted page its customer stops can be put back for 7 days; its
 *  topic is dropped for good. */
export const TAKE_DOWN = Object.freeze({
  PUT_BACK_DAYS: 7,
} as const);                                                   // §7

/** Autopilot publishes one page every `cadenceDays`, and a site that has gone
 *  `stallFactor` times that with no page delivered is told to the owner, on
 *  that day and every such span after it until one is. */
export const AUTOPILOT_STALL = Object.freeze({ cadenceDays: 1, stallFactor: 2 } as const); // §7

/** SPEC §6 (*Topics by business fit*): two searches whose stored top tens
 *  share this many page addresses are one topic, so one page serves both. */
export const SAME_TOPIC_SHARED_ADDRESSES = 4 as const;        // §6

/** SPEC §6: a page younger than this is never the target of a refresh.
 *  Drafted default; the owner may correct it. */
export const REFRESH_MIN_AGE_DAYS = 30 as const;               // §6

/** What a brief and the supply checks read of the site's own pages. The week
 *  itself keeps no mix: it takes the highest-value topics (owner 2026-11-08). */
export const CONTENT_MIX = Object.freeze({
  /** How many of the next ranked topics a brief names as planned. */
  WINDOW_DAYS: 7,
  /** The types that answer rather than sell: a Q&A, a how-to or documentation. */
  NON_COMMERCIAL_TYPES: Object.freeze(["qa", "how_to", "documentation"] as const),
  /** How many of the site's own published and planned pages a brief is
   *  handed, newest first. */
  BRIEF_PAGES_MAX: 100,
});                                                            // §7

/** How many live pages of one content type judged *Not moving*, with none *Working*, rank new topics of it lower. */
export const KIND_NOT_WORKING_AT = 2 as const;                 // §6

/** §7's Improve trigger: "Customer ranks 4–30, page thin". The band is
 *  inclusive at both ends. The bought SERP is a top ten (`transport.ts` fixes
 *  depth 10), so only 4–10 is observable; the band is stated as the spec
 *  states it, so widening what is bought needs no edit here. */
export const IMPROVE_POSITION_BAND = Object.freeze({ min: 4, max: 30 } as const); // §7

/** SPEC §6 (D15): a live page is close to being quoted where it ranks inside
 *  this band for its target, inclusive, or an answer to a tracked prompt
 *  cited it inside `ANSWER_RATE_WEEKS`. Its update has first claim on a day. A search Google shows it for that is its
 *  own question counts with `impressions` over 28 days. */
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

/** The most other searches a page's reading keeps. */
export const VARIANTS_MAX = 3;

/** The owner's guards (rulings 90 and 91): two independent reports dated within 14 days, and an event cut at a word to 60 characters. */
export const HOT = Object.freeze({ sources: 2, days: 14, eventChars: 60 });

/** An event first reported within 7 days, then within 14 (the coordinator's defaults under ruling 97). */
export const TIMELY = Object.freeze({ week: 4, fortnight: 2 });

/** How many held rows one pass's judgement may also score. */
export const HELD_ROWS_JUDGED = 20;

/** How old a stored SERP may be to say anything of its search. */
export const TOP_TEN_MAX_AGE_DAYS = 30;

/** The drafted thresholds of an offering results page (SEO ruling,
 *  2026-10-20); the owner may correct them. */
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

/** A site ranking fewer than `rankedBelow` searches is new, and its own offering or asked questions earn `points` (R31). */
export const NEW_SITE = Object.freeze({ rankedBelow: 30, points: 1 });

/** The points each part is worth (owner ruling of 2026-10-19, "all as
 *  recommended"). A part that does not apply is not stored. */
export const POINTS = Object.freeze({
  fit: { 3: 3, 2: 1 } as Readonly<Record<number, number>>,
  demand: { measured: 2, asked: 1 },
  aiGap: 2,
  rising: 2,
  linkedByAi: 1,
  outsized: -2,
  noFootprint: -2,
  works: 1,
  notWorkingHere: -1,
});

/** The quarterly change in searches, in percent, from which a search is rising. */
export const RISING_QUARTERLY_PCT = 30;
