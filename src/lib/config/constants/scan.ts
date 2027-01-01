// src/lib/config/constants/scan.ts — reading a site, the free and paid pass bounds, scoring and the report. Imports nothing.

/** Every AI engine the product knows, with the steps that ask it: `battery` the answer columns, `prompts` the tracked prompts, `visits` the
 *  readers and visitors a hosted page counts. The order is the order each step lists them in. */
export const AI_ENGINES = Object.freeze({
  ai_overview: ["battery"],
  ai_mode: ["battery", "prompts"],
  chatgpt: ["battery", "prompts", "visits"],
  perplexity: ["visits"],
  claude: ["visits"],
  gemini: ["visits"],
  copilot: ["visits"],
} as const);

type AiEngine = keyof typeof AI_ENGINES;
type EngineStep = (typeof AI_ENGINES)[AiEngine][number];
type EngineOf<S extends EngineStep> = { [E in AiEngine]: S extends (typeof AI_ENGINES)[E][number] ? E : never }[AiEngine];

function enginesOf<S extends EngineStep>(step: S): readonly EngineOf<S>[] {
  const all = Object.keys(AI_ENGINES) as AiEngine[];
  return Object.freeze(all.filter((engine): engine is EngineOf<S> => (AI_ENGINES[engine] as readonly EngineStep[]).includes(step)));
}

export const BATTERY_ENGINES = enginesOf("battery");          // SPEC §6.2
export const PROMPT_ENGINES = enginesOf("prompts");
export const AI_BLOG_ENGINES = enginesOf("visits");           // SPEC §6 (d)

/**
 * The knowledge base's bounds — SPEC §5.
 *
 * `MAX_PAGES` is how many pages one read asks about, the home page's links
 * first (`site-profile/crawl.ts`), so the read's cost does not
 * grow with the site. Twenty pages hold the home page, the pricing, product
 * or service, about, FAQ and location pages of a site of any size.
 *
 * `PAGE_INPUT_CHARS` is how much of one page's cleaned prose a call
 * carries: a pricing or features page is rarely longer, and at ~4
 * characters a token it is 2,000 tokens of input, 0.2¢. `BUDGET_C` is the
 * most one pass spends on the whole read, a tenth of `CAPS.DEEP_C`: a page
 * is asked about only while the budget still holds the most that page can
 * cost, so the read never ends above it. `STEP_MS` is the step's own
 * clock, inside the 300 s a job invocation has. A page whose text has not
 * changed since the last read is not asked about again.
 *
 * `PAGE_ITEMS` bounds what one page may answer with, per list,
 * `PAGE_QUESTIONS` the most buyer questions one page yields, its own FAQ
 * and the model's read together, and `ITEMS` what the whole base keeps per
 * list once the pages are merged.
 */
export const KNOWLEDGE_BASE = Object.freeze({
  MAX_PAGES: 20,
  PAGE_INPUT_CHARS: 8_000,
  PAGE_MIN_CHARS: 200,
  CONCURRENCY: 6,
  BUDGET_C: 15,
  STEP_MS: 200_000,
  PAGE_ITEMS: 8,
  PAGE_QUESTIONS: 20,
  ITEMS: 40,
  OFFERINGS: 12,
  ITEM_CHARS: 300,
  ANSWER_CHARS: 600,
  DEMO_PHRASES: 500,
  /** A site that serves an empty JavaScript shell (SPEC §6): the most pages
   *  one pass has the vendor draw, and the longest it waits for them. Twelve
   *  pages are 1.8 cents at `PRICE_BOOK.RENDERED_PAGE_C`. */
  RENDERED_PAGES: 12,
  RENDER_MS: 60_000,
} as const);

/** The longest each line a business gives on Your Business may be. Its own offers and answers stop where the writer's lists do:
 *  12 offerings, and 12 lines of proof less the founder's two. `LINES` bounds one save. */
export const OWN_FACTS = Object.freeze({
  NAME_CHARS: 80,
  JOB_CHARS: 200,
  LINE_CHARS: 200,
  PHONE_CHARS: 40,
  OFFERS: 12,
  ANSWERS: 10,
  LINES: 200,
} as const);

/** SPEC §2: how long a pass waits for the vendor's rendered read of a home
 *  page whose plain read was a bot-protection page. One ask, inside
 *  `reading_your_site`'s own ten seconds on the free path. */
export const CHALLENGE_RENDER_MS = 5_000;

/** Drafted defaults the owner may correct: a free pass's plain read of the
 *  home page gives up after `FREE_READ_MS`, and a home page that did not
 *  answer by then is asked once of the vendor's browser, waited on for
 *  `RENDER_MS` beside the ranked rows — so a slow site's rendered read and
 *  its listing in search both fit inside `reading_your_site`'s ten seconds.
 *  A paid pass keeps the fetcher's own eight seconds. */
export const SLOW_HOME = Object.freeze({
  FREE_READ_MS: 5_000,
  RENDER_MS: 3_500,
} as const);

/** SPEC §2: the one second read of a home page that answered with an error
 *  or a rate limit. It waits what the server's `Retry-After` asks, or
 *  `WAIT_MS` where it asks nothing, and is not made where the server asks for
 *  more than `MAX_WAIT_MS`: the wait is spent inside `reading_your_site`'s
 *  own ten seconds on the free path. */
export const HOME_RETRY = Object.freeze({
  WAIT_MS: 1_000,
  MAX_WAIT_MS: 3_000,
} as const);

/** SPEC §2: what a site's listing in search must hold before its market is read from it, where bot
 * protection kept the reader off its own pages. Fewer ranked searches than `minSearches`, or fewer
 * than `minDescriptive` that say anything beyond the brand's own name, is too thin to name a
 * market, and the pass does not guess. `maxPages` and `snippetChars` bound what one profile call
 * is sent. */
export const SEARCH_FOOTPRINT = Object.freeze({
  minSearches: 10,
  minDescriptive: 5,
  maxPages: 25,
  maxSearches: 100,
  snippetChars: 320,
} as const);

/** The fewest visible characters a home page holds for its market to be
 *  read from it. Under this the page says nothing of what the business
 *  sells, so the market is read from its listing in search, as for a home
 *  behind bot protection (`src/lib/scan/pass/market.ts`). A shell whose
 *  only words are a title naming the business is over it: the panel's
 *  baeckerei-hinkel.de holds 46. */
export const HOME_TEXT_FLOOR_CHARS = 20;

/** The most of the customer's own page text one `profile` call may carry,
 *  in characters of the prompt it is serialised into — home first, the
 *  pricing page in what remains, cut at a word boundary
 *  (`src/lib/market/questions/profile.ts`). An own document may be up to
 *  `OWN_DOCUMENT_MAX_BYTES`, so without this a large marketing site's
 *  reservation alone could pass `CAPS.FREE_C` (or the model's context window)
 *  and leave the profile, the market, the twelve and the AI answers
 *  unmeasured. 20 000 is ~5.3k tokens with the fixed instruction, at ~4 chars
 *  a token; `tests/scan/free/cost-bound.test.ts` adds the free pass up from
 *  the pins with it and holds the sum under `CAPS.FREE_C`. Only the prompt is
 *  bounded — the measurement reads the whole document. */
export const PROFILE_INPUT_MAX_CHARS = 20_000 as const;

/** The site profile's bounds — SPEC §2: up to 100 pages (20 on a free pass) read from the
 *  sitemap and internal links, one run per scan, inside the existing egress
 *  caps and the 12¢ ceiling.
 *
 *  `MAX_PAGES` is the only place that number is written. `CRAWL_MS` is the
 *  crawl's share of the pass: the free pass runs under
 *  `TIMING.reportCeilingS`, and a crawl that spent the whole of it would leave
 *  the market, the twelve and the score unmeasured — so the crawl stops at its
 *  budget and records what it has. `CONCURRENCY` is what makes 100 documents
 *  fit that budget at all (one at a time at the fetcher's own 8 s timeout
 *  could not); it is small enough that the crawl is never the reason a
 *  customer's own server is slow. `PAGE_SAMPLE_CHARS` bounds what each page
 *  contributes to the voice prompt, the way `PROFILE_INPUT_MAX_CHARS` bounds
 *  the profile's: the prompt is bounded, the inventory reads every page it
 *  fetched.
 *
 *  `VOICE_INPUT_MAX_CHARS` is 4 000 and not the profile call's 20 000 because
 *  of the 12¢ ceiling: `llm()` reserves twice the estimated input plus the
 *  output pin, so a 20 000-character prompt alone would put the free pass
 *  over it. Four thousand characters is several pages of the customer's own
 *  prose, which is what reading a voice takes. */
export const SITE_PROFILE = Object.freeze({
  MAX_PAGES: 100,
  /** A free pass's crawl, most informative first: the knowledge read's twenty. */
  FREE_MAX_PAGES: KNOWLEDGE_BASE.MAX_PAGES,
  CRAWL_MS: 12_000,
  /** SPEC §5: the crawl holds at most 8 MB in total, and a site's
   *  `Crawl-delay` is honoured up to 1 s between reads — a longer one is
   *  applied as 1 s, and the time budget above then decides how much of the
   *  site that pace reaches. */
  CRAWL_MAX_BYTES: 8_000_000,
  CRAWL_DELAY_MAX_MS: 1_000,
  CONCURRENCY: 6,
  PAGE_SAMPLE_CHARS: 600,
  VOICE_INPUT_MAX_CHARS: 4_000,
  /** How much of an about or team page's visible text is kept, and how many
   *  such pages, to tell whether one names a page's author. */
  ABOUT_TEXT_CHARS: 6_000,
  ABOUT_PAGES: 3,
} as const);

/** SPEC §2: the one logo the free scan keeps per site, for the gallery at
 *  `/scans` and the landing's strip. It is read off the home document the
 *  crawl already holds, so choosing it costs nothing; fetching it is at most
 *  `MAX_TRIES` image reads inside one `BUDGET_MS`, and 0¢ — a read of the
 *  site's own server, like every other own-document read. `MAX_BYTES` keeps a
 *  stored logo small enough to serve from our own origin sixteen to a page;
 *  `MIN_ICON_PX` is what makes a declared `icon` "large" rather than a 16px
 *  favicon. */
export const SITE_LOGO = Object.freeze({
  MAX_TRIES: 2,
  BUDGET_MS: 3_000,
  MAX_BYTES: 65_536,
  MIN_ICON_PX: 96,
  /** The full logo's tone, read off its opaque pixels; fitted to 24 sites, so tuned here. Under `EMPTY` cover it drew
   *  nothing, from `OPAQUE` it carries its own background, `LIGHT` white with under `DARK` dark needs a dark tile,
   *  and `MIXED` white beside `DARK` dark is legible on no tile. */
  TONE: { EMPTY: 0.02, OPAQUE: 0.95, LIGHT: 0.6, MIXED: 0.25, DARK: 0.1, WHITE_L: 230, DARK_L: 100 },
} as const);

/** SPEC §9's technical-issue checks over the crawled pages.
 *
 *  `SLOW_PAGE_MS`: a page is slow when the crawl's own fetch of its document
 *  took at least this long, and a second read of it did too (one slow read is
 *  a cold start as often as a slow page). It is the one speed signal that
 *  costs nothing beyond the crawl itself; a page served from the cache has no
 *  timing and is left out of the set the count is measured over.
 *
 *  `CRITICAL_PAGE_SHARE`: a per-page check is "Worth fixing" from one page
 *  and "Critical" once at least this share of the set it was measured over
 *  is affected. A site-wide fault (a `noindex` home page, no sitemap, an AI
 *  reader blocked) is "Critical" whenever it is present. */
export const SITE_ISSUES = Object.freeze({
  SLOW_PAGE_MS: 3_000,
  CRITICAL_PAGE_SHARE: 0.25,
} as const);

export const BATTERY = Object.freeze({
  QUESTIONS: 12, MEASURED_PAGES_MAX: 25, COMPETITORS_MAX: 5,
  /** The market's buyer prompts a deep pass asks AI Mode beside the twelve,
   *  so the rivals are concluded from answers in the market it measures
   *  (drafted default, the owner may correct it; 3.2¢ live). */
  MARKET_PROMPTS: 8,
} as const);

/** BUILD §11's free-path bounds, plus two that stop a script walking past
 *  them.
 *
 *  `scansPerIpPerHour` and `scansPerDay` alone would let one
 *  network run 5 scans an hour for 24 hours — 120 scans, 1440¢ — and let one
 *  domain be claimed over and over from different networks, because the
 *  stored report that makes a repeat free is read at the report address and
 *  not by the admission order the API route calls.
 *
 *  The other two are drafted defaults the owner corrects:
 *   - **`scansPerIpPerDay: 20`.** Four hours at the hourly bound: 240¢,
 *     about a quarter of `DAILY_PRODUCT_CEILING.baseC` with no paying site.
 *     A visitor scanning their own site and a few rivals is in single digits.
 *   - **`scansPerDomainPerDay: 3`.** One domain's first scan, one
 *     "measure what's missing" and one "measure again" is every route the
 *     product itself offers into a fresh measurement of one address in a
 *     day; at 12¢ a scan the domain costs at most 36¢ however many
 *     networks ask for it. A correction re-measures inside the report and
 *     never through admission, so it does not spend one of the three. */
export const FREE_BOUNDS = Object.freeze({
  scansPerIpPerHour: 5, scansPerDay: 200,
  scansPerIpPerDay: 20, scansPerDomainPerDay: 3,
} as const);

/** Every abuse limit, counted in Postgres by `src/lib/limits`: at most `max` tries per `key` in `windowS` seconds. */
export const ABUSE_LIMITS = Object.freeze({
  sign_in: [
    { key: "email", windowS: 900, max: 3 },
    { key: "email", windowS: 86_400, max: 10 },
    { key: "network", windowS: 3600, max: 20 },
  ],
  lead: [
    { key: "email", windowS: 86_400, max: 3 },
    { key: "network", windowS: 3600, max: 10 },
    { key: "scanId", windowS: 86_400, max: 5 },
  ],
  email_change: [{ key: "user", windowS: 86_400, max: 10 }],
  /** Towns listed while a founder types, one a pause. */
  place_search: [{ key: "user", windowS: 3600, max: 600 }],
  tool_check: [{ key: "network", windowS: 3600, max: 30 }],
  /** The FAQ tool's paid uses: the network's, then everyone's (`CAPS.TOOL_FAQ_C`). The same website the same day is no new use. */
  tool_faq: [{ key: "network", windowS: 86_400, max: 3 }],
  tool_faq_day: [{ key: "product", windowS: 86_400, max: 10 }],
  checkout: [{ key: "network", windowS: 3600, max: 10 }],
  web_person: [{ key: "site", windowS: 86_400, max: 3 }],
  /** Websites entered for a free first page: each is read at no cost. */
  first_page_site: [
    { key: "network", windowS: 3600, max: 10 },
    { key: "network", windowS: 86_400, max: 20 },
  ],
  /** New free first pages written the same day; one more is written the next. */
  first_page: [{ key: "network", windowS: 86_400, max: 2 }],
  free_scan: [
    { key: "product", windowS: 86_400, max: FREE_BOUNDS.scansPerDay },
    { key: "network", windowS: 3600, max: FREE_BOUNDS.scansPerIpPerHour },
    { key: "network", windowS: 86_400, max: FREE_BOUNDS.scansPerIpPerDay },
    { key: "domain", windowS: 86_400, max: FREE_BOUNDS.scansPerDomainPerDay },
  ],
} as const);

/** The free first page around its writing (SPEC §2). `open` is the switch: off, only the owner and the test customer reach the flow. */
export const FREE_PAGE = Object.freeze({
  open: true as boolean,
  /** Pages kept for a later day start only while the day's free spend is under this share, so the rest stays for that day's visitors. */
  keptShare: 0.5,
  /** Kept pages that surely fit one day's share: only these are told a day. */
  keptDated: 5,
  /** A request older than this is written no more. */
  keptDays: 7,
  /** What a visitor gave is deleted this long after the request, and a website without an address after these days. */
  leadMonths: 12,
  visitDays: 30,
  /** Longer than one job may run, so a claim this old is a dead run's. */
  claimStaleMinutes: 10,
  /** Runs of one page that ended with no answer before it is given up. */
  tries: 4,
  /** When the wait says it is taking longer than usual. */
  slowAfterS: 180,
} as const);

export const TIMING = Object.freeze({
  // The design ceiling fires before the platform's, with margin to write the
  // partial report. The free pass runs inside the `POST /api/scan`
  // invocation, which the platform freezes at `platformCeilingS`; a design
  // ceiling above it could never fire, and the reader would see a failed scan
  // instead of the partial report. `tests/scan/ceilings-pins.test.ts` holds
  // the two in that order.
  //
  // 50 leaves ten seconds under the platform bound for the ending to be
  // decided and the partial report stored, and still clears the free pass's
  // two Haiku calls with room. `reportTargetS` is the p95 the pass aims at:
  // ten seconds under the ceiling, the same margin the ceiling keeps under
  // the platform's.
  reportTargetS: 40, reportCeilingS: 50, deepReleaseMin: 10, progressHeartbeatS: 30,
  /** The platform's own ceiling on the `POST /api/scan` invocation, in
   *  seconds — `export const maxDuration` on that route, which must stay a
   *  literal there because Next reads route segment config out of the
   *  source at build time. This is the same number, pinned where the engine
   *  can read it; `tests/scan/ceilings-pins.test.ts` reads the route source
   *  and fails if the two ever disagree. 60 is the plan this product
   *  deploys to (Hobby). */
  platformCeilingS: 60,
  /** The ceiling on one invocation of a job step on `/api/jobs`, in
   *  seconds — `export const maxDuration` on that route, a literal there
   *  for the same reason as above. Not `platformCeilingS`: the project runs
   *  fluid compute, whose default and plan ceiling is 300, and the onboarding
   *  pass's measurement step (every question's SERPs, ChatGPT and AI Mode
   *  reads, rival sizing, the extra seeds) runs in one invocation and does
   *  not fit in the free request path's 60. */
  jobsCeilingS: 300,
  /** The time ceiling on a paid pass's measurement (deep and weekly), in
   *  seconds — its own, never the free report's `reportCeilingS`, which is
   *  too short for twelve SERPs. The measurement step runs in one
   *  `/api/jobs` invocation, so the ceiling sits inside `jobsCeilingS` with
   *  room to compose and store the report before the platform freezes the
   *  invocation. */
  paidPassCeilingS: 240,
  /** How long before that ceiling a paid pass stops waiting on its asks
   *  (drafted default, the owner may correct it). A standard-queue ChatGPT
   *  task can wait minutes, so without a reserve the pass never scores,
   *  sizes its rivals or ends `complete`. An ask still queued here is that
   *  engine's unmeasured cell; the pass goes on to score inside its ceiling. */
  paidPassAskReserveS: 25,
  /** How many further job steps read the tracked-prompt answers a weekly
   *  pass paid for and stopped waiting on (drafted default, the owner may
   *  correct it). Each waits up to `paidPassCeilingS` inside its own
   *  invocation and buys nothing; three rounds give a task about a quarter
   *  of an hour from its post. */
  weeklyCollectRounds: 3,
  /** Longer than any weekly pass, its step retries included, takes to end: a row `running` past it is dead, and a finished one is planned. */
  weeklyPassEndsWithinS: 3 * 3_600,
  /** How long before `reportCeilingS` a free scan stops waiting for a
   *  queued Google read (SPEC §6): the time it keeps to score, compose and
   *  store the report inside its ceiling. A read still queued then is that
   *  search's unmeasured cell. */
  freePassAskReserveS: 5,
  /** How long a free report says it is still reading the searches its pass left unread (SPEC §2,
   * the owner may correct it). The `scan/finish-reads` job is delivered in seconds and reads
   * inside `paidPassCeilingS`; a line past this window would be a promise nothing is keeping, so
   * it goes and the report stands. */
  finishReadsNoticeS: 600,
  /** How long before `platformCeilingS` a free pass still running in its
   *  request marks its own row `failed`. Past the design ceiling a pass is
   *  only storing its partial report; one still going here is about to be
   *  frozen, and its `running` row would refuse the visitor's network until
   *  the sweep came round. The margin is the time that one guarded write
   *  needs; a report stored after it overwrites the failure with the truth. */
  requestBudgetMarginS: 3,
  /** How long past the platform's ceiling a free row still `running` has to
   *  be before the sweep (`src/lib/scan/stuck.ts`) calls it a ghost. The
   *  sweep keys on the platform bound, not the design one: a row at 50 s
   *  may be writing its partial report, while a row past the platform bound
   *  is frozen and nothing is coming back for it.
   *
   *  The margin covers what sits between the row's own clock and that
   *  freeze — `created_at` is written at admission, before the response and
   *  before `after()` hands the pass over — plus a partial-report write in
   *  flight at the moment of freezing. 30 s covers all of it, and costs
   *  nothing: the sweep runs on the maintenance tick
   *  (`MAINTENANCE_TICK_MINUTES`), so a wider margin never delays a row by
   *  more than the tick it would have waited for anyway. */
  sweepMarginS: 30,
} as const);

/** BUILD §5's four score bands, as lower bounds on a 0–100 score:
 *  "0–24 Invisible · 25–49 Hard to find · 50–74 Findable · 75–100 Dominant".
 *  Boundaries only — the four words are `SCORE_BANDS` in the copy registry,
 *  which is why this is named `SCORE_BAND_BOUNDS`. */
export const SCORE_BAND_BOUNDS = Object.freeze({
  invisible: 0, "hard-to-find": 25, findable: 50, dominant: 75,
} as const);

/** The score's numeric coefficients: "Answerability = shape of the home +
 *  measured pages, 0–100, floored at 1" and "`directAnswers` = question
 *  headings whose first block is 40–320 visible chars ÷ all headings × 100".
 *  The window is closed at both ends. `PRESENCE_FLOOR`
 *  (`src/lib/measure/score.ts`) is deliberately not a fourth member: equal to
 *  `answerabilityFloor` by coincidence of value, not by derivation. */
export const SCORING = Object.freeze({                    // BUILD §5
  directAnswerCharsMin: 40,   // inclusive
  directAnswerCharsMax: 320,  // inclusive
  answerabilityFloor: 1,
} as const);

/** The guard an automatic re-score's dry run must hold before the tick asks for the apply (SPEC §2,
 * the owner may correct it). A score that moves further than this, or a scored scan that loses its
 * number, is a move nobody expected; the dry run is held for the master session to read, and
 * nothing is written. */
export const RESCORE_GUARD = Object.freeze({
  maxScoreMove: 15,
  /** A report with at least this many measured rivals that a re-score leaves with none. */
  rivalsLostFrom: 3,
} as const);

/** How long an answered re-score run is kept; the runs the next one reads are kept past it. */
export const RESCORE_RUNS_KEPT_DAYS = 30;

/** SPEC §0 and §2: how a score says how sure it is, and how Presence weighs its two halves. `z` is
 * the Wilson interval's (95%) over the AI answers each rate is read from; a score whose range is
 * wider than `roughWidth` points, or read from fewer than `closeMinReads` Google results, is a
 * "rough estimate", else a "close estimate". "AI answered none" is only said over at least
 * `noneMinReads` results read; fewer is AI not read. `searchWeight` and `aiWeight` are Presence's
 * weighted mean, so one zero does not collapse it. Not in `SCORING`, which holds the score's three
 * coefficients. */
export const SCORE_ESTIMATE = Object.freeze({
  z: 1.96,
  roughWidth: 8,
  closeMinReads: 6,
  noneMinReads: 4,
  searchWeight: 0.5,
  aiWeight: 0.5,
} as const);

export const SEVERITY_THRESHOLDS = Object.freeze({
  blocked_readers: Object.freeze({ mid: 1, high: 3 } as const),   // 0 = low; 1–2 mid; >= 3 high
  missing_pages: Object.freeze({ mid: 1, high: 10 } as const),
} as const);

/** The answer readers (SPEC §9): the crawlers an AI answer is drawn from. Googlebot is one of them
 * — Google's AI answers need only a page that is indexed and may show a snippet. The
 * blocked-readers count, the score's access gates and the robots fix lines read this list; the
 * training crawlers are `AI_TRAINING_CRAWLERS`, and a site that turns those away has made a
 * choice, not a fault. The hosted robots policy allows both lists by name. An empty list fails
 * `tests/config/constants.test.ts`'s non-empty row. */
export const AI_READER_AGENTS = Object.freeze([              // SPEC §9
  "Googlebot", "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot",
] as const);

// The free path's own bounds — BUILD §6.4 and §11
export const FREE_RESCAN_WINDOW_D = 7 as const;              // BUILD §6.4
export const FAILURE_COOLDOWN_H = 24 as const;               // BUILD §6.4
export const MARKET_REMEASURE_H = 24 as const;               // an unread market on a ranked site, measured again at most this often

/** A customer's change of website or market starts at most one paid check in
 *  `changeDays` days (SPEC §4); a later one is measured on Monday. `runningHoldMin` is
 *  how long a started pass that has not ended is treated as still under way:
 *  one pass at a time, and a pass the platform lost stops blocking the next
 *  after it. */
export const REMEASURE = Object.freeze({                      // SPEC §6
  changeDays: 7,
  runningHoldMin: 30,
  /** How long the side panel states a finished pass's end — done, failed or
   *  stopped — before it says nothing. Long enough to be read by a founder
   *  who stepped away while it ran. */
  endShownMin: 30,
  /** At most this many broader categories are offered. */
  suggestions: 3,
});

/** *Read My Site Again Now*: how long a press may go unanswered before the card says the read failed, past the job's own longest
 *  step, and how often the open card asks. Whether the button is drawn is decided off the newest `offerScans` scans of each kind
 *  (two, since the newest may have read no page), `offerReads` page texts first. */
export const READ_AGAIN = Object.freeze({ waitMs: 6 * 60_000, askMs: 10_000, offerScans: 2, offerReads: 10 } as const);

// ── Egress — BUILD §6.4
/** Bound on one DNS resolution inside `resolvesInDns()` (`src/lib/egress/dns.ts`).
 *  The fetch bound (8 s default, 15 s hard max) does not cover the bare
 *  "does this name resolve" question, which is asked where a human is
 *  waiting on a setup or settings form. A healthy resolver answers in well
 *  under a second; 5 s is long enough for a slow authoritative server and
 *  short enough that a hanging resolver never holds the form longer than
 *  a fetch would. */
export const DNS_TIMEOUT_MS = 5000 as const;                  // BUILD §6.4
/** The size cap on one read of the customer's own documents — the home page,
 *  its pricing page and the tier's extra pages (`src/lib/measure/own-fetch.ts`
 *  passes it as `safeFetch`'s `maxBytes`). Modern marketing home pages carry
 *  more than 2 MB of HTML in inline scripts and styles, which the fetcher's
 *  own 2 MB default refuses; vendor and rival reads keep that default. Above
 *  this cap the read is still refused, never truncated: a truncated document
 *  would mis-measure answerability. */
export const OWN_DOCUMENT_MAX_BYTES = 6_000_000 as const;     // BUILD §6.4

// Report removal on written request
/** The status a removed domain's report address serves. Gone, not Not Found:
 *  the address existed and its report was taken down at the domain owner's
 *  request, and the one written line served with it names the address that
 *  brings it back. */
export const REPORT_REMOVED_STATUS = 410 as const;

/** The free pass's seconds and cents per stage. Rows run in `STAGES` order: deadlines sum them in this order.
 *  The market's row holds two profile calls and a keyword read asked twice; the twelve go out at once and are waited for past their row. */
export const STAGE_BUDGETS = Object.freeze({
  reading_your_site: Object.freeze({ seconds: 10, cents: 2.0 }),
  reading_access_rules: Object.freeze({ seconds: 1, cents: 0 }),
  reading_your_market: Object.freeze({ seconds: 22, cents: 5.0 }),
  checking_your_presence: Object.freeze({ seconds: 1, cents: 0 }),
  asking_the_twelve: Object.freeze({ seconds: 5, cents: 5.0 }),
  scoring: Object.freeze({ seconds: 1, cents: 0 }),
});

/** How long a profile call waits alone before a second is sent beside it, and the least time a further reading needs left. */
export const PROFILE_HEDGE_MS = 7_000;

/** The most the phrasing call can bill, rounded up: two attempts at Haiku's price, 2 × 700 tokens out (0.70¢) and
 *  2 × ~1,420 in (~0.28¢, estimated for twelve 80-character searches in the longest locale), ~0.98¢. */
export const PHRASING_RESERVE_C = 1.0;

/** All twelve at once: a paid question is three calls and waves of four overrun an invocation's ceiling; queued free reads would start late waves after the scan's time.
 *  The cap is still checked against every reservation in flight. */
export const PAID_SERP_FANOUT = 12;

/** The share of a pass's SERP reads that may time out. More fails. */
export const SERP_TIMEOUT_SHARE = 0.2;

/** How many failures in a row, counted per pass, before an AI engine is asked no more. */
export const ENGINE_GIVE_UP_AFTER = 2;

/** Fewer market questions than this and the pass has nothing to plan pages from. */
export const MARKET_QUESTION_FLOOR = 1;

/** The longest a cached copy of a report or the gallery lives: a clear that never landed waits at most this. */
export const CACHE_CEILING_S = 3600;

/** A targeted noindex (a reader named, not every reader) halves the gate. */
export const TARGETED_NOINDEX_GATE_FACTOR = 0.5;

/** Where the saturating log curve reads the full scale: this many evidence
 *  tokens per 1k visible chars, or more, is "dense". */
export const EVIDENCE_SATURATION_PER_1K = 20;

/** AIPresence is `max(1, 100 × answers naming or linking the site ÷ answers
 *  read)`; the floor is §5's. */
export const AI_PRESENCE_FLOOR = 1;

/** Presence's own floor, apart from `SCORING.answerabilityFloor`: §5 states the two independently. */
export const PRESENCE_FLOOR = 1;

/** A question read off a page holds this many words, and at most this many characters. */
export const PAGE_QUESTION_MIN_WORDS = 3;
export const PAGE_QUESTION_MAX_CHARS = 300;

/** The share of the main content's text a `data-nosnippet` must cover. */
export const NOSNIPPET_MAIN_CONTENT_SHARE = 0.5;

/** How many social profiles one page contributes: a footer lists a handful. */
export const MAX_PROFILES = 10;

/** Google's floor for a result's icon (SPEC §7). */
export const ICON_MIN_PX = 48;

/** Caps on what a stored ChatGPT answer keeps of its searches and reads, so each payload grows by about 2 KB at most. */
export const AI_FAN_OUTS_MAX = 8;
export const AI_RETRIEVED_MAX = 20;

/** How much of an AI answer's text is kept: enough to read whom
 *  it names, never the whole page of a long answer on every stored SERP. */
export const AI_OVERVIEW_TEXT_MAX_CHARS = 4000;
