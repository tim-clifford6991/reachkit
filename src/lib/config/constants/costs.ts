// src/lib/config/constants/costs.ts — vendor and model prices, spend ceilings, the plan's price, the job runner and account lifetimes. Imports nothing.

// ── Price book, caps, battery, location — BUILD §6.1
export const PRICE_BOOK = Object.freeze({
  RANKED_FREE_ROWS: 50, RANKED_FREE_COST_C: 1.8,
  RANKED_PAID_ROWS: 300, RANKED_PAID_COST_C: 4.8,
  RANKED_RIVAL_ROWS: 100, RANKED_RIVAL_COST_C: 2.4,
  SUGGESTIONS_COST_C: 1.8,
  SERP_LIVE_C: 0.2, SERP_STD_C: 0.06,
  /** The queue at the vendor's high priority (SPEC §6): twice the normal
   *  queue's price, charged on each task posted. A free scan's and a first
   *  pass's Google reads. */
  SERP_STD_HIGH_C: 0.12,
  /** Pages of ten the vendor adds to every organic read, whatever its depth, to check it for swapped results. */
  SERP_REPAIR_PAGES: 1,
  /** Google News, live, ten results (SPEC §7): the vendor's own charge, 0.2 cents a call. */
  NEWS_LIVE_C: 0.2,
  /** Labs keyword overview (SPEC §6): the vendor's list price, one cent a request and a hundredth
   * of a cent a keyword. */
  KEYWORD_OVERVIEW_REQUEST_C: 1, KEYWORD_OVERVIEW_KEYWORD_C: 0.01,
  /** Google AI Mode, live: the vendor's list price, 0.4 cents a page, twice a
   *  live organic read. The deep pass buys it: its twelve and its market
   *  prompts (`BATTERY.QUESTIONS + BATTERY.MARKET_PROMPTS`) are 20 asks, 8
   *  cents of `CAPS.DEEP_C`'s 150. */
  AI_MODE_LIVE_C: 0.4,
  CHATGPT_SCRAPE_STD_C: 0.12, AI_MODE_STD_C: 0.12,
  /** One page as a browser draws it (SPEC §6): On-Page instant pages with
   *  JavaScript on, 0.15 cents a page; the read of the HTML it kept is free. */
  RENDERED_PAGE_C: 0.15,
} as const);

/** The per-scan, per-week and per-draft ceilings BUILD §6.1 pins, and the per-site daily
 *  one. The product-wide daily ceiling is `DAILY_PRODUCT_CEILING`
 *  below, because it is not one figure.
 *
 *  `DAILY_SITE_C` bounds one site for the same UTC day, so a single site in a
 *  retry loop cannot consume the product's shared ceiling and refuse every
 *  other customer's pass, draft and publish until midnight. It is read over
 *  the same ledger, for every paid call made against a scan row that carries
 *  a `site_id`; a free scan has no site and is bounded by `FREE_BOUNDS`.
 *  30 days at it stay under the launch price a month (SPEC §6 *Per-site daily cap*). No recorded day lost a kept page
 *  at it. It is under `DRAFT_C`, so in one UTC day it ends a site's writing first, and a deep pass that spends all
 *  of `DEEP_C` leaves that day's page to the next. The call that reaches it may finish past it.
 *
 *  The UTC day and not the site's, because the two figures are read off one
 *  ledger in one call, and a site-local day would make "today" mean two
 *  different windows inside a single refusal. */
export const CAPS = Object.freeze({
  FREE_C: 12, DEEP_C: 150,
  /** SPEC §6 *Weekly cap*: everything a site's week buys (the pass, its top-up, the Monday research, market changes and
   *  the hot offer) spends from this one sum; only `WEEK_AFTER_C` is held for the steps after the pass. */
  WEEK_C: 75,
  /** A day's pages on Opus 5.5, reserved at the vendor's own input count (`INFERENCE_INPUT_RESERVE`): research on
   *  Sonnet 5.5 (two calls of ~7.3¢ reserved, ~13¢ billed), a write reserved at its 12 288-token cap (~36¢, ~23¢
   *  billed), its one retry (~36¢), a list page's fit check (~1.3¢) and the fix (~29¢ reserved) come to ~116¢, so a retried
   *  write is never refused its fix. A day with no retry bills about 37¢ before any fix. The owner set 250¢: two
   *  expensive failed attempts (~164¢ on one day) plus one more full write and its fix. It paces a day's
   *  pages and is never why a day has none: past it, each attempt of a date with no page opens with one page's room. */
  DRAFT_C: 250,
  /** One website's free first page (SPEC §2), summed over every retry on its scan row. Reserved: the read ~10¢, its judgement
   *  ~2.5¢, ChatGPT 0.12¢, a write or its fix ~15¢ each and each check ~5¢; billed, about 20¢, 13¢ more with a fix and 4¢ more with a last look. */
  FIRST_PAGE_C: 45,
  /** One use of the FAQ tool, reserved whole before its one call: about 1.9¢ at the most for 18 000 characters, 0.7 to 0.9¢ billed in its first try.
   *  `ABUSE_LIMITS.tool_faq_day` of them are 25¢ of `FREE_DAY_C`, what the free pages kept for the day leave of their share
   *  (`FREE_PAGE`: 5 × 45¢ of 250¢), so the tool takes none of theirs. */
  TOOL_FAQ_C: 2.5,
  DAILY_SITE_C: 150,
  /** The test sites' one shared day, summed across them, while the owner proves sources on them. */
  TEST_DAY_C: 1000,
} as const);

/** Cents of `CAPS.WEEK_C` the weekly pass, its typing and its top-up leave unspent for the steps that must run
 *  after them: the week's titles (~3¢ reserved) and the Monday commit's target SERPs (2.4¢) always find room, and the changed-fact
 *  calls, last of the three, the ~1.6¢ left: reachkit.app's fullest pass is ~2.5¢, and a page whose call is refused waits for the next. */
export const WEEK_AFTER_C = 7;

/** The product-wide ceiling for one UTC day, in cents: `baseC` plus
 *  `perPayingSiteC` for each site with active access now, counted hourly, so
 *  the guard against a runaway grows with the customers it serves instead of
 *  being reached on an ordinary Monday. An unreadable count never
 *  raises it. */
export const DAILY_PRODUCT_CEILING = Object.freeze({ baseC: 1000, perPayingSiteC: 100 } as const);

/** What free work (calls on a scan with no site) may spend in one UTC day: half the fixed day, so paying customers
 *  always keep the rest. The highest whole day the ledger holds is 87¢. */
export const FREE_DAY_C = DAILY_PRODUCT_CEILING.baseC / 2;

/** The two crossings of the day's product ceiling the owner is told about, as
 *  fractions of it: four fifths, and the ceiling itself. Fractions rather
 *  than cent figures, so the warning cannot drift away from the ceiling it
 *  warns about. */
export const SPEND_ALERT_AT = Object.freeze({ warn: 0.8, ceiling: 1 } as const);

/** When the owner is told DataForSEO credit is running out: fewer days left
 *  than `runwayDays` at the trailing week's spend, or under `floorC` cents,
 *  since at zero every draft fails. Two weeks, so a failed auto-recharge
 *  still leaves time for a top-up by hand. */
export const VENDOR_LOW = Object.freeze({ runwayDays: 14, floorC: 1000 } as const);

/**
 * US dollars for one euro.
 *
 * Every figure the product records is a US cent, the currency both vendors
 * bill in. `npm run costs` judges the test sites' day in euros with this rate; no paid call is stopped by it.
 *
 * `rate` is the European Central Bank's euro foreign exchange reference
 * rate for `asOf`: https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml.
 * It is a pin, not a feed. Set it again when the dollar has moved by more
 * than a few per cent, with the new date.
 */
export const USD_PER_EUR = Object.freeze({
  rate: 1.0695,
  asOf: "2026-12-24",
  source: "ECB euro foreign exchange reference rate",
} as const);

/** The sales tax inside a price, the German standard rate (§ 12 (1) UStG): https://www.gesetze-im-internet.de/ustg_1980/__12.html */
export const PRICE_TAX = Object.freeze({ rate: 0.19, asOf: "2026-12-27" } as const);

/** What Stripe keeps of one monthly charge: a standard EEA card's share and fixed fee, and Billing's share. Other cards
 *  cost more. https://stripe.com/de/pricing */
export const CARD_FEES = Object.freeze({ card: 0.015, fixedEurCents: 25, billing: 0.007, asOf: "2026-12-27" } as const);

/** The test sites' day, `CAPS.TEST_DAY_C`, in euros: judged on what the vendors billed where it is known, with a
 *  warning at three quarters. Read by `npm run costs` and the owner's cost page. */
const TEST_DAY_CAP_EUR = CAPS.TEST_DAY_C / 100 / USD_PER_EUR.rate;
export const TEST_DAY_EUR = Object.freeze({ cap: TEST_DAY_CAP_EUR, warn: TEST_DAY_CAP_EUR * 0.75 } as const);

/** Per-token model prices, cents per million tokens. `costCents` for one call
 *  is `tokensIn/1e6 * inCentsPerM + tokensOut/1e6 * outCentsPerM`, computed at
 *  the call site (`src/lib/llm/tiers.ts`): this file holds the price, never
 *  the formula. */
export const INFERENCE_PRICE_BOOK = Object.freeze({
  haiku: Object.freeze({ inCentsPerM: 100, outCentsPerM: 500 } as const),
  /** `claude-sonnet-5`'s list price per million tokens, in cents: the pass's
   *  market, rival and business-fit judgements (SPEC §6). */
  sonnet: Object.freeze({ inCentsPerM: 200, outCentsPerM: 1000 } as const),
  /** `claude-opus-5-5`'s list price per million tokens, in cents: the tier a
   *  customer's page and its fix are written on (SPEC §0 *Strongest models*).
   *  4 US dollars in and 20 out per million tokens, the standard price on
   *  https://platform.claude.com/docs/en/about-claude/pricing. */
  writer: Object.freeze({ inCentsPerM: 400, outCentsPerM: 2000 } as const),
  /** `claude-sonnet-5-5`'s list price per million tokens, in cents: the research step's claims reading. 2 US dollars in
   *  and 10 out, the standard price on https://platform.claude.com/docs/en/about-claude/pricing. */
  research: Object.freeze({ inCentsPerM: 200, outCentsPerM: 1000 } as const),
} as const);

/** The wall clock one `llm()` call may hold, per tier, in milliseconds: the
 *  whole call, every attempt inside it included.
 *
 *  `haiku` is 15 000 because a structured call to `claude-haiku-4-5` from a
 *  cold serverless function does not answer inside 3 s.
 *
 *  The budget is the call and not the attempt because how many attempts
 *  `llm()` spends is its own retry policy, which no caller can see, so one
 *  budget per call is the only figure the pass's arithmetic can be written
 *  from: two calls × `haiku` = 30 s of the 60 the platform
 *  allows the free pass's invocation (`maxDuration`,
 *  `src/app/api/scan/route.ts`), leaving the other 30 to everything else that
 *  pass buys. */
export const INFERENCE_TIMEOUT_MS = Object.freeze({
  haiku: 15_000,
  /** One judgement over every candidate of a pass: a longer answer on a
   *  slower model, made once, in the paid pass's derivation step and never on
   *  the free path. */
  sonnet: 60_000,
  /** One call that writes a whole page, or fixes one (SPEC §7): up to 12 288 output tokens on Opus
   * 5.5, whose writes took 61 s at p95 and its fixes 33 s. The draft job's invocation is bounded
   * by `TIMING.jobsCeilingS`; `PIPELINE.fixBeforeMs` keeps the fix call inside it. */
  writer: 120_000,
  /** The claims reading of up to seven pages: Sonnet 5.5 took 14.2 s at p95 and 14.7 s at most on the cited pages. */
  research: 20_000,
} as const);

/** The vendor SDK's own retry layer, off. `@anthropic-ai/sdk` defaults
 *  `maxRetries` to 2, which would make every `llm()` attempt three requests
 *  and three times the wall clock `INFERENCE_TIMEOUT_MS` reads as. `llm()`
 *  (`src/lib/llm/index.ts`) owns the one retry policy; this is passed to the
 *  vendor client explicitly so the total attempt budget is a number a reader
 *  can add up rather than a default they must know. */
export const INFERENCE_MAX_RETRIES = 0 as const;

/** The most output one `llm()` call may generate, per call site, in tokens:
 * carried to the vendor as the request's own `max_tokens` and used for the
 * up-front cost reservation (`src/lib/llm/index.ts`). Keyed by call site
 * because the site, not the tier, decides how long an answer can honestly
 * be. The key set is the closed call-site list: `llm()`'s `site` is typed as
 * these keys, so a call site with no budget does not compile.
 *
 * Each figure is the smallest the site's schema can need with headroom, at
 * ~4 chars per token, so a long answer cannot spend the call's time budget
 * and leave none for the retry:
 * - `profile` — seven fields, three short strings and four lists capped
 *   by `PROFILE_LIST_BOUNDS` (27 short strings at most): ~300 needed; the
 *   offerings, kind and reach: ~120 more.
 * - `question-phrasing` — at most `BATTERY.QUESTIONS` `{ id, text }`
 *   pairs of one question each: ~30 a pair, ~360 needed.
 * - `generate.write`, `generate.fix` — a whole page in parts (SPEC §7).
 * - `generate.fit_check` — `{ suspected: { index, claims, of, nearest, supported }[] }`, at most 15 of ~80 each: a
 *   cut-off answer is no answer, and every sentence of the business would then be dropped. */
/** The most words a page's one write call is asked for: 2,400 at 3.25 tokens a word is about 7,800 of
 *  `generate.write`'s 12 288, room for the ~16% a writer runs over its aim. Only the aim; the ceiling still holds. */
export const WRITE_AIM_MAX_WORDS = 2400;

/** How far a call's input runs past `llm()`'s four-characters-a-token estimate, where the vendor's
 * own count was measured above it: the tool's schema is billed too, and JSON with links splits
 * finer. Measured writes billed 22,089 and 22,131 tokens against ~14,150 estimated (1.56), its
 * research calls 21,656 and 24,831 against 15,750 and 16,750 (1.48 at most), and the same-question
 * call about 1.5. Reserving under the bill let the ledger settle 56.10¢ for 63.55¢ billed. */
export const INFERENCE_INPUT_RESERVE: Readonly<Partial<Record<string, number>>> = Object.freeze({ "generate.write": 1.6, "generate.research": 1.5, "topic-same-question": 1.6 });

/** The same for each call of the free first page and the FAQ tool, whose small inputs the tool's schema outweighs: `schema` tokens for it, and
 *  `perChar` for the text. Its measured calls billed at most 0.4 a character beside about 1,500. */
export const FIRST_PAGE_INPUT_RESERVE = Object.freeze({ schema: 1500, perChar: 0.45 } as const);

export const INFERENCE_MAX_OUTPUT_TOKENS = Object.freeze({
  /** Up to four offerings (a name, a category, a weight), a kind and a reach
   *  beside the seven fields: ~120 more. */
  profile: 900,
  /** The free first page's one read of a site: the business (~300), what proves it (~350) and ten questions with their passages (~200 each). */
  "first-page.read": 3400,
  /** One verdict of ~130 for each of those questions: a question that reads well is not written out again; and whose each of four passages of proof is, ~10 each. */
  "first-page.judge": 1800,
  /** The names in one ChatGPT answer. */
  "first-page.names": 300,
  /** A page of at most 750 words, its passages and what is missing: ~1,900 billed for 530 words in English, more in German. */
  "first-page.write": 4608,
  /** Each claim of that page, ~70 each, at most about fifty: cut off, the page would have no check. */
  "first-page.check": 3600,
  /** Five questions of ~120 with their passages and pages and three open ones, more in German. */
  "tool.faq": 1600,
  "question-phrasing": 700,
  /** `{ pairs, apart }`, ~14 an entry and up to ~1.4 entries for each topic listed, asked or not: ~3,000 at 150 topics.
   *  One cut off all the same is asked again as halves (`judgeSameQuestion`). 4.1¢ of output reserved at the Sonnet price:
   *  where the week has no room for a call its searches stay unread, and each is asked on its day. */
  "topic-same-question": 4096,
  /** `{ scores: { i, fit, fact, angles }[], subjects }` over at
   *  most `TOPIC_FIT.maxCandidates` searches: ~21 a score as the model writes
   *  it, and ~60 an angle, two on at most `TOPIC_FIT.titled` 3s, so
   *  about 4,300 at 80, and ~3 an index in `subjects`, ~500 with its names. A business of one
   *  place is answered at ~50 a score, `TOPIC_FIT.placedCandidates` at a time. Bounded by `TYPING_RESERVE_C`. */
  "topic-fit": 5120,
  /** `{ titles: { i, angles }[] }` over a committed week's untitled new pages, at most `PLAN_DEPTH` (10): ~60 an
   *  angle, two each, ~1,300 at 10. About 3¢ reserved at the Sonnet price, under `CAPS.WEEK_C`. */
  "topic-title": 2048,
  /** `{ problems: string[], decisions: string[] }`, at most
   *  `BUYER_SEARCHES.max` searches: ~15 each, ~30 for a long one.
   *  A kind of buyer's `{ differs, searches }` takes at most ~310. */
  "topic-buyer-searches": 700,
  /** SPEC §7 (stage 3): the whole page in one call — its title, short answer, takeaways, every
   * section, closing line and buyer questions. A list page's body word costs up to 3.25 output
   * tokens with its links, FAQ and parts' framing (7,520 tokens for 2,311 words), and the same
   * input wrote 6,526 tokens one run and over 8,192 the next, so 12 288 holds a page at its
   * ceiling with the writer's spread; the writer is asked for at most `WRITE_AIM_MAX_WORDS`. About
   * 36¢ reserved a write: research ~15¢ + write ~36¢ + fit ~1.3¢ is ~52¢; a retry and the fix fit
   * `CAPS.DRAFT_C`. `generate.fix` is the one fix call of stage 4 and returns the page whole
   * again. */
  "generate.write": 12288,
  "generate.fix": 12288,
  /** The lead's free first page (SPEC §2): the same write call, sized so the
   *  seam's reservation — two attempts — fits `CAPS.FREE_C`. 3 072 tokens is
   *  a page of about 1,800 words in parts; a lead's page is a Q&A or a
   *  documentation page, at most 1,500. */
  "generate.write_free": 3072,
  /** The claims read off at most `RESEARCH.pagesPerCall` public pages: `RESEARCH.claimsPerCall` quotations of at
   *  most `RESEARCH.claimWords` words with their labels, ~110 each, and a label a page. One cut off all the same is
   *  asked again as two halves (`readClaims`). */
  "generate.research": 2560,
  /** `{ results: { result, about, event, sensitive, names }[] }` over at most
   *  `RESEARCH.recentJudged` news results: ~35 a result. */
  "generate.news_fit": 400,
  /** `{ read: number[] }`, at most `RESEARCH.looks` result numbers: ~15 needed. */
  "generate.source_pick": 128,
  /** `{ changes, angles: string[] }`, at most three searches of under fifteen words. */
  "generate.hot_angle": 300,
  "generate.fit_check": 1536,
  /** The site profile's one call (SPEC §2): the site name, its products and
   *  claims, and the five-member brand-voice summary with the paragraph the
   *  customer reads. Prose the customer edits, not a set of tokens: an answer
   *  with every list the schema allows filled is ~800 tokens, and a smaller
   *  pin truncates the tool's input and stores `voice: null` on a site
   *  that read fine. Paid only, never on the free pass; two attempts at 1 200 reserve 1.2¢.
   *  `tests/site-profile/your-voice.test.tsx` holds a full answer to this pin. */
  "site-profile": 1200,
  /** The places a changed fact stands on one live page, each rewritten to the new sentence: up to ~12 titles, cells or
   *  sentences of ~60 tokens on reachkit.app's pages; 1,024 out is 0.5¢, inside the page's 2¢. */
  "generate.fact_correct": 1024,
  /** `{ changes }` for one `FACT_CHANGE_CALL`: ~45 tokens for each lost price or count with its new sentence, ~80 for a long one.
   *  ~580 on the fullest call of reachkit.app's pages; a call reserves ~1¢ at the Haiku price. */
  "generate.fact_change": 1500,
  /** The market ReachKit concludes for a site: every list at its schema's most (4 synonyms, 5 differentiators, 6 not
   *  our market, 4 watch) and buyer, job and reason a long sentence each is ~3,700 characters, ~1,250 tokens at a
   *  German word's 3 a token; 900 cut answers off. 1 800 reserves 1.8¢ an attempt at the Sonnet price, 0.9¢ more. */
  "market-inference": 1800,
  /** Its rivals — up to ten candidates of nine fields with a reason each. A
   *  German reason takes more tokens than an English one, and a cut-off answer
   *  is cut at the same place on the temperature-0 retry, so the pass would
   *  pay to conclude no rival at all. English sites answer in about 1,300. */
  "rival-inference": 2400,
  /** SPEC §6: a market's candidate search terms — up to ten short phrases with a flag each, and
   * up to eight needs: ~330 needed. */
  "market-terms": 500,
  /** SPEC §6: one verdict for each search a pass is about to measure — up to 24 short objects: ~450
   * needed. */
  "market-searches": 900,
  /** SPEC §5: one page's share of the knowledge base — eight short lists
   *  bounded by `KNOWLEDGE_BASE.PAGE_ITEMS`, each item a phrase or one
   *  sentence: ~900 needed on a full pricing page. */
  "site-knowledge": 1400,
} as const);

/** A call site's sampling temperature, where it has one pinned. Absent, the
 *  vendor's default (1.0) stands. A `FIXED_REQUEST` tier's model refuses a
 *  temperature, so the sonnet tier's sites carry none. */
export const INFERENCE_TEMPERATURE: Readonly<Partial<Record<keyof typeof INFERENCE_MAX_OUTPUT_TOKENS, number>>> =
  Object.freeze({
    "topic-buyer-searches": 0,
    // The same page read twice says the same thing about the business.
    "site-knowledge": 0,
  });

/** A call site whose whole call may outlast its tier's `INFERENCE_TIMEOUT_MS`, in milliseconds; none is on the free scan's path. */
export const INFERENCE_SITE_TIMEOUT_MS: Readonly<Partial<Record<keyof typeof INFERENCE_MAX_OUTPUT_TOKENS, number>>> = Object.freeze({
  "tool.faq": 25_000,
  "topic-buyer-searches": 20_000,
  "generate.news_fit": 20_000,
});

/** A call site asked fewer times than the seam's two, where a retry buys
 *  nothing: what it missed is asked again next pass. */
export const INFERENCE_ATTEMPTS: Readonly<Partial<Record<keyof typeof INFERENCE_MAX_OUTPUT_TOKENS, 1>>> = Object.freeze({
  "topic-fit": 1,
  // A visitor's one free use is one call, whatever came of it.
  "tool.faq": 1,
  // Missed titles are asked again at the site's next daily run.
  "topic-title": 1,
  // A page whose answer was missed waits for the next pass.
  "generate.fact_change": 1,
  // A missed pick reads the results in their order.
  "generate.source_pick": 1,
  "rival-inference": 1,
});

/** A call site whose answer is a judgement of its input alone, served again for the same input inside this many days:
 *  a changed fact is judged once per change, however often the site is read. */
export const INFERENCE_REUSE_D: Readonly<Partial<Record<keyof typeof INFERENCE_MAX_OUTPUT_TOKENS, number>>> = Object.freeze({
  "generate.fact_change": 90,
  // One website's first page is read and judged once, whoever asks next and however often a run is retried.
  "first-page.read": 7,
  "first-page.judge": 7,
  "first-page.names": 7,
  "first-page.write": 7,
  "first-page.check": 7,
  profile: 30,
  "site-profile": 30,
  "question-phrasing": 30,
  "topic-buyer-searches": 30,
});

export const CACHE_WINDOWS_D = Object.freeze({
  own: 7, rival: 30, serp: 30, suggestions: 30,
  /** The news search of *current insights* (SPEC §7): what a market published is asked once a day
   * at most. */
  news: 1,
  /** The weekly target re-check's SERP window, the exception to `serp`, so a
   *  re-check run to detect movement is never served from a month-old cache
   *  wearing this week's date. */
  serpWeeklyRecheck: 7,
  /** Google sent scrapers false organic results until the vendor repaired them: a first page stored before this is not
   *  served. It refuses nothing once `serp` days have passed. */
  serpRepairedFrom: Date.UTC(2026, 11, 22),
  /** The paid AI battery — AI Mode and the ChatGPT scraper — deliberately
   *  not 7. Weekly runs fire hourly on each site's own local Monday, so two
   *  runs are 168 hours apart or slightly less (a DST shift moves the local
   *  hour); at 7 days a run landing an hour early is served last week's
   *  answer. Six days leaves 24 hours of slack and still buys nothing twice
   *  inside one weekly cycle. `serpWeeklyRecheck` carries the same hazard at 7. */
  aiBattery: 6,
} as const);
export const EMAIL_CHANGE_TTL_H = 24 as const;
export const SIGNIN_LINK_TTL_H = 24 as const;
/** A sign-in link asked for again inside this many minutes is the same link. */
export const SIGNIN_LINK_REUSE_MIN = 15 as const;
/** A chase or a reminder carries the unspent link of its last try, so a retry never cancels it, with half the link's life left. */
export const MAILED_LINK_REUSE_MIN = SIGNIN_LINK_TTL_H * 30;
export const ERASURE_DAYS = 30 as const;
export const EXPORT_DEADLINE_MS = 120_000 as const;
export const HOSTED_RETENTION_DAYS = 30 as const;
/** How long a renewal Stripe has not reported paid or failed keeps access: up to 72 h to finalise the invoice, then up to 3 days of webhook retries. */
export const RENEWAL_COLLECT_DAYS = 7 as const;
export const HOSTING_END_REMINDER_DAYS = 7 as const;
export const MAINTENANCE_TICK_MINUTES = 15 as const;

// ── Vendor client
/** The one endpoint whose vendor charge is data-dependent: `serpOrganic`
 *  with `loadAsyncAiOverview: true` reserves the base price times this
 *  multiplier — the vendor's own rule, "Add one base price" — and the ledger
 *  settles the documented charge read off the response
 *  (`src/lib/vendors/dataforseo/serp.ts`). Prices the reservation, never the
 *  customer-visible number. */
export const ASYNC_AIO_SURCHARGE_MULTIPLIER = 2 as const;

/** Vendor-side request shape the price book prices but does not name as a
 *  row of its own. The standard-queue figures are the
 *  vendor's published turnaround ("5 minutes on average · The target
 *  turnaround time is 45 minutes"): a `mode: "std"` call polls `task_get`
 *  every `stdQueuePollIntervalS` seconds and gives up — `unmeasured`, never a
 *  throw — at `stdQueueDeadlineMin`. */
export const VENDOR = Object.freeze({
  suggestionsRows: 50,          // BUILD §6.1: "SUGGESTIONS_COST | 1.8¢ / call @ 50 rows"
  /** The difficulty ceiling is bought rounded up to one of these: near enough that rows above it do not fill the call, and
   *  crossed at most once per tenfold growth, so a site growing week by week stays a cache hit. */
  suggestionsDifficultyBands: Object.freeze([30, 40, 50, 60, 70, 80, 90, 100] as const),
  /** How deep an organic or news SERP is bought. A page past it is read
   *  from the site's ranked rows. */
  serpDepth: 10,
  stdQueuePollIntervalS: 10,
  stdQueueDeadlineMin: 45,
  /** How often a pass somebody is waiting for asks whether its queued Google
   *  read is ready (SPEC §6). High-priority tasks are ready 3–25 s after they
   *  are posted, so ten seconds between asks would spend most of a free scan's
   *  wait not looking. A `task_get` is free. */
  waitedQueuePollIntervalS: 2,
  /** The wall clock one vendor request may hold, in milliseconds. Every call
   *  takes this unless its call site names another. */
  requestAbortMs: 10_000,
  /** SPEC §6: what a paid pass's SERP request may hold. Live reads answer in 6–10 s and a share of
   * them pass the 10 s bound, each billed. A free scan keeps `requestAbortMs`. */
  paidSerpAbortMs: 30_000,
  /** A news read whose Google `goto` links the vendor resolves: that adds at least 40 s, up to 260 s. Held under the job
   *  step's 300 s with room for the pages and judgement after it. */
  resolvedNewsAbortMs: 150_000,
  // No shorter free-path bound: these calls take longer than five seconds, and an aborted call is still billed.
  /** The shape of the payload `ranked_keywords` caches, as a number that is
   *  part of that call's cache key. Version 2 carries the vendor's own
   *  `total_count` beside its rows; reading an older bare array back as
   *  `{ rows, total }` would report every cached rival as having no rows.
   *  Bumping it retires old entries by never asking for them again — nothing
   *  is deleted, which is this seam's rule everywhere. */
  rankedPayloadVersion: 2,
} as const);

// ── The job runner — BUILD §11
/** The fixed fan-out bound: no job fans out across customers inside one
 *  invocation past a fixed concurrency, so a slow site never starves the rest
 *  of Monday. Ten is wide enough that a Monday's fan-out is not serialised
 *  behind one slow site and narrow enough that one tick cannot open more
 *  vendor work than the cost seam's caps were sized for. */
export const JOB_FAN_OUT_CONCURRENCY = 10 as const;
/** How many per-site runs of one job go at once, across every site; one
 *  site runs one at a time whatever the job. */
export const JOB_SUBJECT_CONCURRENCY = 5 as const;
/** Per-site runs that call a model start at most this often, so a zone's
 *  due hour does not arrive at the model vendor as one burst. */
export const LLM_RUN_THROTTLE = Object.freeze({ limit: 10, periodSeconds: 60 } as const);
/** The hourly draft tick's minute, off the minute the other hourly jobs read in. */
export const DRAFT_TICK_MINUTE = 3 as const;
/** The box trigger's claims a UTC day, per test site. */
export const BOX_TRIGGER_CAP = Object.freeze({ test: 8, site: 1 } as const);
const MORNING_DRAFT_TICK = 8 * 60 + DRAFT_TICK_MINUTE;
/** The minutes of the UTC day around the 08:00 hour's draft tick, 07:30 up to 08:30, when the box trigger sends nothing. */
export const BOX_TRIGGER_QUIET = Object.freeze({ from: MORNING_DRAFT_TICK - 33, until: MORNING_DRAFT_TICK + 27 } as const);

// ── Payments — BUILD §13
/** The price, in minor units of its currency: the three pins the Stripe
 *  Price object is built from and checked against. Minor units because that
 *  is what the payment vendor's own Price object carries, so no caller ever
 *  multiplies by a hundred.
 *
 *  No sentence about the price lives here. What a founder reads is
 *  `PRICE_COPY_KEYS`' two keys in the copy registry, and this file holds
 *  no key and no currency sign — `tests/config/constants.test.ts` asserts
 *  both. */
export const PRICE_EUR_CENTS = 4900 as const;
export const PRICE_CURRENCY = "eur" as const;
export const PRICE_INTERVAL = "month" as const;

/** How long after a completed payment nobody has signed in before the
 *  address is written to again. Deliberately not `MAINTENANCE_TICK_MINUTES`,
 *  which holds the same number and bounds how often the tick that notices
 *  runs: a five-minute tick would not change when a founder is chased. */
export const PAYMENT_CHASE_MINUTES = 15 as const;
/** How long after a completed payment with no account opened before the
 *  backstop opens one from the payment alone and tells the owner. With the
 *  15-minute tick behind it, both happen within the hour. */
export const PAYMENT_BACKSTOP_MINUTES = 30 as const;
/** How far back the backstop lists checkouts by when they opened: one stays
 *  payable for 24 hours, and a day is left for the retries. */
export const PAYMENT_BACKSTOP_LOOKBACK_H = 48 as const;

/** How long a `job_days` row is kept: past it, `account/daily` deletes it. */
export const JOB_DAYS_KEPT_DAYS = 35;

/** How long an own or rendered page read keeps its html; past it the facts and text kept from it stand in. */
export const PAGE_HTML_KEPT_DAYS = 30;

/** How long a hashed network address or limit count is kept; the privacy page promises it. */
export const HASHES_KEPT_DAYS = 2;

/** How long after the payment its checkout return still signs the buyer in. */
export const CHECKOUT_RETURN_WINDOW_MS = 60 * 60 * 1000;

/** The most one page's correction call may spend, in cents, inside the site's day. */
export const FACT_CORRECTION_CALL_C = 2;

/** A model call's attempts unless `INFERENCE_ATTEMPTS` names its site: one retry, both inside the same `binding.timeoutMs`, so a retry never doubles the call's bound. */
export const INFERENCE_DEFAULT_ATTEMPTS = 2;

/** The most one box-triggered run may spend: a test site's first pass and its one measuring again, and a test write. */
export const RUN_MAX_C = Object.freeze({ first: 2 * CAPS.DEEP_C, write: CAPS.DRAFT_C } as const);

/** A source billed more than this many times its estimate is named in the digest. The caps count the bill. */
export const BILLED_DRIFT = 1.1;

/** The most test sites the box may hold at once. */
export const TEST_SITES_MAX = 4;
