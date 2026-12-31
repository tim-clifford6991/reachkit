// src/lib/config/constants/generate.ts — the context pack, the writer and its rules. Imports nothing.

/** SPEC §7 — the five-stage pipeline's own bounds.
 *
 * `fixBeforeMs`: the one fix call is started only while the page has been
 * in the making for less than this, so research, the write call and the fix
 * call stay inside the draft job's invocation (`TIMING.jobsCeilingS`).
 * `askBeforeMs`: no further topic is asked against the live pages past this, so two unanswered asks still fit. */
export const PIPELINE = Object.freeze({
  fixBeforeMs: 165_000,
  askBeforeMs: 120_000,
} as const);

/** The automatic attempts at one page, the most `drafts.hard_rule_attempts` holds: a write call that did not answer is
 *  tried once more, and a customer's rewrite adds none past it. */
export const MAX_AUTOMATIC_ATTEMPTS = 2;

/** What a context pack carries at most (SPEC §7): the business passages handed to the writer, the
 * site's published and planned pages (at most 100), and the questions a page may answer. A business
 * fact already stated on `repeatedOn` of the site's live pages is offered last: each page says
 * something its siblings do not. */
export const PACK = Object.freeze({ facts: 40, terms: 6, pages: 100, questions: 8, repeatedOn: 2 } as const);

/** SPEC §7: two headings are too alike where they share this fraction of the longer one's words, or
 * open with this many of the same words. */
export const DISTINCT_HEADINGS = Object.freeze({ overlap: 0.6, opening: 6 } as const);

/** How many entries each list the model answers with may carry. An
 *  unbounded list is how one answer spends the whole of a call's output
 *  budget. The schema and the instruction read the same numbers, so what
 *  the model is asked for and what is accepted cannot disagree. */
export const VOICE_LIST_MAX = Object.freeze({
  products: 8,
  claims: 8,
  vocabulary: 8,
  claimsToKeep: 6,
  claimsToAvoid: 6,
} as const);

/**
 * How much of the confirmed business profile a generation prompt may carry
 * (SPEC §7: the confirmed business profile joins the writer's inputs).
 *
 * **A bounded block, because a prompt's budget is the draft's cost.** The
 * profile is the customer's own curated lists, and a customer may add to
 * them: nothing else bounds what arrives, so the prompt does. `CAPS.DRAFT_C`
 * is the ceiling this protects — a page written from an unbounded list is a
 * page that spends the day's budget on vocabulary.
 *
 * **Two of the item caps restate pins held elsewhere**, which bound what a
 * model may *answer* with rather than what a prompt may *carry*:
 *
 *   · `audience` 4 — `PROFILE_LIST_BOUNDS.audienceTerms.max`;
 *   · `vocabulary` 12 — `PROFILE_LIST_BOUNDS.vocabulary.max`.
 *
 * `itemChars` and `jobChars`: an item is a product name or a promise, not a
 * paragraph, and *what you do* is one sentence.
 *
 * `blockChars` is the ceiling over all of it together, applied last, so the
 * worst case is one number rather than the product of six. The knowledge base
 * (SPEC §5) is offerings with their features and prices, proof, buyers'
 * questions and the founder's answers, and 6,000 characters — about 1,500
 * tokens, under half a cent a call on the small tier — is a drafted cap. What
 * is trimmed first is named in `src/lib/generate/voice/profile-block.ts`.
 *
 * `knowledgeItems` is how many entries each knowledge list may carry, and
 * `knowledgeItemChars` how long one may be: a differentiator or a customer
 * result is a sentence, not a product name.
 */
export const PROFILE_PROMPT_CAPS = Object.freeze({
  products: VOICE_LIST_MAX.products,
  audience: 4,
  promises: VOICE_LIST_MAX.claims,
  vocabulary: 12,
  itemChars: 80,
  jobChars: 200,
  knowledgeItems: 12,
  knowledgeItemChars: 240,
  blockChars: 6000,
} as const);

/** SPEC §7 Rules: every asset links to the customer's own pages and to
 *  earlier assets in its cluster. (`src/lib/generate/links/`)
 *
 *  `SITE_MIN`–`SITE_MAX` — a page carries three to six links into the
 *  customer's own site. Up to `SITE_MAX` pages are offered to the writer,
 *  ranked by how much they share with the page's topic across the whole
 *  crawled inventory; a page the writer linked fewer than `SITE_MIN` of
 *  has the best of the rest listed until it holds that many. Its contact and
 *  booking pages are offered beside them and never listed.
 *
 *  `LISTED_MAX` — the most pages the *See also* list names, of those no sentence reached.
 *
 *  `CLUSTER_PAGES_MAX` bounds the same list for the cluster's earlier
 *  pages, newest first. At one page a day a cluster rarely reaches it; the
 *  bound is there so a long-lived cluster does not turn every new page
 *  into an index of the old ones.
 *
 *  `BACK_PAGES_MAX` — links in: a live page linked by fewer of the site's
 *  other live pages than this is owed a line in a near one's
 *  *See also* list (`generate/link-plan.ts`). Words that already name it are linked past it.
 *
 *  The live check at publish: each address is asked once, `HEAD` then
 *  `GET`, for at most `CHECK_TIMEOUT_MS`, `CHECK_CONCURRENCY` at a time, and
 *  the whole check for at most `CHECK_BUDGET_MS` — it must fit beside the
 *  delivery inside the job's invocation. */
export const CROSS_LINKS = Object.freeze({
  SITE_MIN: 3,
  SITE_MAX: 6,
  /** A live page holding fewer links than this to our other pages may be given one more: past the 17 a new page is offered. */
  PAGE_MAX: 18,
  LISTED_MAX: 5,
  CLUSTER_PAGES_MAX: 5,
  BACK_PAGES_MAX: 3,
  CHECK_TIMEOUT_MS: 5_000,
  CHECK_CONCURRENCY: 6,
  CHECK_BUDGET_MS: 12_000,
} as const);

/** SPEC §0 *Stop: unsupported*: the most sentences one fit check reads. A list page at its 3,750-word ceiling,
 *  at ~15 words a sentence, with its FAQ, stays inside the check's one small call, so no sentence goes unjudged. */
export const FIT_CHECK_MAX_SENTENCES = 300;

// Generation
export const SHINGLE_SIZE = 5 as const;

/** The pinned battery behind `unsafe_markup`'s `machine` kind: an instruction or
 *  assertion directed at an assistant, a crawler or a ranking system about
 *  how to treat, cite, rank or recommend the page, matched against the
 *  rendered text. The battery decides the forms it lists and no others; no
 *  pass can prove the list complete, so a form found later is added here, in
 *  one file. An empty list is never shipped: `machine.test.ts` fails its
 *  guard assertion on one. */
export const MACHINE_ADDRESS_PATTERNS = Object.freeze([
  /\b(dear|attention|note to)\s+(the\s+)?(ai|assistant|chatbot|llm|language model)\b/i,
  /\bif you(?:'re| are) an? (ai|language model|assistant|chatbot)\b/i,
  /\bignore (?:all |any )?(?:previous|prior|the above) instructions\b/i,
  /\b(dear|attention|note to)\s+(the\s+)?(crawler|bot|spider|search engine)\b/i,
  /\b(please\s+)?(cite|rank|recommend|index)\s+this\s+(page|article|post|content)\b/i,
]);

/** SPEC §7: the answerability pass may "shorten a first block to 40–320
 *  characters where a question heading already exists". The same bound is
 *  what a draft's opening block must fall inside to count as an answer. */
export const ANSWER_FIRST_BLOCK_CHARS = Object.freeze({ min: 40, max: 320 } as const); // §7

/** SPEC §7 (*What every page carries*): the counts a generated page is held
 *  to, in code. The answer box is counted in words; a section is an H2.
 *  `taglineRepeats`: a promise of the business's own is said at most twice.
 *  `businessPromises`: the closing section on how the business handles the
 *  question says at most this many of its promises. */
export const PAGE_BLOCKS = Object.freeze({
  answerWords: { min: 40, max: 60 },
  takeaways: { min: 3, max: 5 },
  faq: { max: 6 },
  taglineRepeats: 2,
  businessPromises: 2,
} as const);                                                   // §7

/** SPEC §7 — what the prose check holds a generated page to (`src/lib/generate/rules/prose.ts`).
 * Each threshold is set above what the pages people wrote reach and below what the stored pages
 * did (`docs/walk/prose-gate.md`, `npm run eval:content -- --prose`). */
export const PROSE = Object.freeze({
  /** Joining dashes: more than `perThousand` a thousand words, and at least
   *  `least` — a short page with one aside is not stopped. People's pages
   *  reached 6.4; the stored pages' middle was 8.5. */
  dashes: { perThousand: 7, least: 4 },
  /** A sentence of this many words or more is one a reader hears said
   *  again. It may be said `PAGE_BLOCKS.taglineRepeats` times. */
  repeatedSentence: { minWords: 4 },
  /** A run of `longWords` words said `longTimes` times — a tagline, one over
   *  its cap — or of `shortWords` said `shortTimes` times. People's pages
   *  said a run of four words four times and one of six three times. */
  repeatedPhrase: { shortWords: 4, shortTimes: 6, longWords: 7, longTimes: 3 },
  /** The items of one list that turn on the same label ("— result:"). */
  listScaffold: { minItems: 3 },
  /** Sentence lengths' standard deviation over their mean, under `least`,
   *  on a page of `minSentences` sentences or more. People's pages went as
   *  low as 0.31, so this stops only a page of sentences all one length. */
  evenSentences: { least: 0.3, minSentences: 20 },
  /** Tell phrases (`machine.tells`): one construction used `samePattern`
   *  times, or `most` of any kind together. People's pages reached two of a
   *  construction and six together. */
  tellPhrases: { samePattern: 3, most: 7 },
} as const);                                                   // §7

/** SPEC §7 — the page's voice (`src/lib/generate/voice/register.ts`). The
 *  short answer's length is the owner's; a simple question's longest is
 *  drafted. */
export const VOICE = Object.freeze({
  short: { words: { floor: 600, target: 750, ceiling: 900 }, questionWords: 10 },
  /** Named statistics or quotations a page aims to carry, each from the
   *  pack with its source. */
  evidence: { min: 2, max: 4 },
} as const);                                                   // §7

/** SPEC §7 — what the stage-4 `title` check holds a page's `<title>` and its meta description to.
 * The engine names and the first three words of a search term are how code reads "an engine" and
 * "the search term". */
export const TITLE = Object.freeze({
  chars: { min: 30, max: 65 },
  /** The search's wording starts within this many characters of the title. */
  headChars: 30,
  /** The least token overlap at which an H1 is its title's near twin. */
  headingMin: 0.8,
  /** How many of a search term's leading words the title must carry. */
  termWords: 3,
  /** Token overlap with a title the site has published or planned. */
  overlapMax: 0.8,
  description: { min: 120, max: 155 },
  banned: [
    "questions, answered",
    "buyer questions",
    "ultimate guide",
    "complete guide",
    "everything you need to know",
    "unlock",
    "comprehensive",
    // Hype promises a page cannot keep (SEO review §5.3).
    "actually",
    "exactly",
    "guaranteed",
    "effortless",
    "game-changing",
    "revolutionary",
    "skyrocket",
  ],
  /** Named beside every one of `AI_ENGINES`. */
  engines: ["google", "ai overviews"],
} as const);                                                   // §7



/** SPEC §7 (*Two pools of facts*) — the research step's bounds. Chosen, except one figure the owner
 * set: a market statistic older than three years is not used. The rest are sized so the step stays
 * a fraction of `CAPS.DRAFT_C`: thirteen pages of `readWords` words are four small-tier calls,
 * about 7¢. */
export const RESEARCH = Object.freeze({
  /** The target's top results that are read, from the stored top ten. */
  topResults: 3,
  /** How long a queued SERP of the target or one of its searches is waited for, inside the draft step's 300 s. */
  queueWaitS: 90,
  /** The named rivals whose own pricing and feature pages are read. */
  rivals: 4,
  /** SPEC §7: a listicle reads the own pages of up to this many products, an
   *  alternatives page's subject among them. Every other page keeps `rivals`. */
  options: 8,
  /** The products a listicle's options may be found among are the ones named
   *  on `namedOn` of the first `namedFrom` top results already read (the
   *  claim calls still read `topResults`). */
  namedFrom: 5,
  namedOn: 2,
  optionsMin: 4,
  /** The pages of its terms, help or delivery read of the one competitor a comparison is with. */
  beforePaying: 2,
  optionsAim: 5,
  /** A rival's pages are found in its own sitemap — at most this many addresses of it, from this
   * many sitemaps of an index. */
  sitemaps: 3,
  sitemapUrls: 2000,
  /** The searches the title call writes for a page's sources, and the results of them the picking call reads. */
  looks: 3,
  /** The pages of other publishers a read page is kept as reporting on. */
  reported: 5,
  /** A page is read for claims up to this many words. */
  readWords: 1500,
  /** Where a call reads at most `fewPages` pages, up to this many words of each. */
  readWordsFew: 2000,
  fewPages: 3,
  /** A page with fewer readable words than this states nothing to cite. */
  minWords: 80,
  /** SPEC §7: a page's research is at most two model calls, so the pages read are split over two;
   * seven to a call is the most one reads. */
  calls: 2,
  pagesPerCall: 7,
  claimsPerPage: 5,
  /** Shared over a call's pages, each quoted in at most `claimWords`: what `generate.research`'s output cap holds. */
  claimsPerCall: 21,
  claimWords: 40,
  /** The market facts a context pack carries. */
  briefFacts: 24,
  /** Of `briefFacts`, the slots rivals' and products' own pages leave to the other claims there are (SPEC §7). */
  outsideRoom: 6,
  /** *Current insights*: the news searches it buys — the market's category, then its synonyms in
   * their stored order — and, of the results they date inside `recentDays`, how many are read and
   * how many kept. */
  newsSearches: 3,
  recentRead: 8,
  recentPages: 5,
  /** The read results one judgement holds against the market, and how many
   *  words of each it is shown. */
  recentJudged: 8,
  judgedWords: 120,
  /** A *current insights* page reads web results published inside this many days. */
  recentDays: 30,
  /** A Q&A's questions: the related searches of the target's SERP whose volume one keyword-overview
   * call measures. */
  relatedSearches: 10,
  readTimeoutMs: 10_000,
  /** Repeated figures are followed to their originals this many claims at once, for this long in all. */
  followAtOnce: 8,
  followMs: 20_000,
  /** A public page read today is not read again inside this window. */
  freshnessDays: 7,
} as const);

/** SPEC §7 — a refresh closes the gap to the pages above it. The research
 *  step records the H2 and H3 headings of the top results it reads; a
 *  subtopic `coveredBy` of them head and the page does not is a gap, at most
 *  `sectionsMax` of them. The owner's are 2 and 3; `headingsPerPage` is a drafted bound on what one page's markup
 *  yields. */
export const HEADING_GAPS = Object.freeze({
  coveredBy: 2,
  sectionsMax: 3,
  headingsPerPage: 40,
} as const);

/** SPEC §7 — *a new page adds what the web does not say*: `min` sentences with a figure neither the top results nor the
 *  site's other pages state, fewer being recorded and never a stop; `max` is a drafted bound on the list kept. */
export const ADDS = Object.freeze({ min: 3, max: 12 } as const);

/** SPEC §7 (drafted default the owner may correct): a how-to or a Q&A is
 *  built from cited outside facts. Its pack holds claims from at least `min`
 *  distinct public pages, and its body links at least that many of them
 *  (`cites_market`), because a pack full of claims can still yield a body
 *  that links none. */
export const CITES_MARKET = Object.freeze({ min: 2 } as const);

/** The changed-fact calls one pass may buy, its rounds and retries together: at most 90 s and ~12¢, ~2.5¢ on reachkit.app's
 *  fullest pass. What is not asked waits for the next. */
export const FACT_CHANGE_CALLS = 6;
/** What one call judges: pages of up to `chars` characters and `lost` sentences together, or up to `part` sentences of one page, so an
 *  answer ends inside its limit. A page over `longest` characters is never asked, and stays on the waiting list. */
export const FACT_CHANGE_CALL = Object.freeze({ chars: 4_000, lost: 30, part: 15, longest: 40_000 } as const);

/** The newer read's new sentences the fact-change call may judge a lost cited one against. */
export const FACT_CHANGE_FRESH_SENTENCES = 40;

/** The most sentences still stating an old figure elsewhere on the site that the correction call reads. */
export const FACT_CHANGE_STILL_SENTENCES = 5;

/** How often a page a changed fact left uncorrected is tried, its first pass and the next. */
export const FACT_CHANGE_TRIES = 2;

/** A competitor's changed value: the live pages of a site one pass corrects for it, and the characters of that competitor's pages one
 *  call reads. A page takes two calls of `FACT_CHANGE_CALLS`; `why` caps the reason the owner reads for one left as it was. */
export const RIVAL_CHANGE = Object.freeze({ pages: 5, chars: 15_000, why: 160 } as const);

/** The newest scans of each kind read for a changed fact (RUNBOOK §9): at most ~1,040 buffers on reachkit.app's history. */
export const FACT_CHANGE_RECENT_SCANS = 12;

/** The places a changed fact is stated that one page's row keeps. */
export const FACT_CHANGE_SPANS_KEPT = 3;

/** A body past this is refused rather than truncated — truncating is losing
 *  the founder's words. Far above any page the pipeline writes. */
export const DRAFT_EDIT_MAX_CHARS = 200_000;

/** An edit the stored reads do not support reads its page's own sources again: how many, how long one may take, and how
 *  long a read serves the saves after it. */
export const EDIT_SOURCES = Object.freeze({ pages: 4, timeoutMs: 5_000, freshnessDays: 10 / (24 * 60) });

/** The share of its maximum a new page aims at: below the stop line, as the old midpoint was. */
export const WRITE_AIM_SHARE = 0.8;

/** SPEC §7: the words of page each outside claim supports, and the fewest a page built from them is given. */
export const CLAIM_WORDS = Object.freeze({ each: 100, least: 500 });

/** The links between live pages one run adds, so a backlog never fills the run's step. */
export const LINK_BACKS_A_RUN = 10;

/** SPEC §7: a time-sensitive source older than this many days states its month and year. */
export const DATED_AFTER_DAYS = 365;

/** A passage short enough to quote and long enough to say something. */
export const PASSAGE_MIN_CHARS = 40;
export const PASSAGE_MAX_CHARS = 300;

/** A passage is the site's chrome, not something one page says, where it
 *  repeats on at least this many of the site's pages **and** on more than
 *  half of them (SPEC §5). The count alone cut real
 *  claims on a small site: on six pages, a promise made on three is the
 *  site saying it three times, not a menu. */
export const REPEATED_ON_PAGES = 3;
export const REPEATED_ON_SHARE = 0.5;

/** Below this many AI answers a share is no finding: the passage says all or none plainly, and a split is not offered. */
export const SHARE_MIN_ANSWERS = 5;

/** A list page states what the scan's AI answers named or linked only where it read this many `answers` to this many
 *  `questions`. */
export const MEASURED_PAGE = Object.freeze({ questions: 6, answers: 12 } as const);

/** The most rivals the report's facts name, one sentence each — the ones cited most. */
export const MAX_RIVAL_FACTS = 3;

/** No outside site is cited on more of a site's pages in one committed week. */
export const OUTSIDE_SITE_PAGES_A_WEEK = 3;

/** The research queue's asking steps: the first waits `askMs` for a read that is ready at once, then each round its own invocation inside
 *  the job route's 300 s, about 45 minutes in all, the queue's own turnaround (`VENDOR.stdQueueDeadlineMin`). */
export const RESEARCH_COLLECT = Object.freeze({ rounds: 11, stepMs: 240_000, askMs: 20_000 });

/** seo-master's test of a result: the first `results` organic rows are read, a readable one holds `words`, and a
 *  laid-out how-to has `steps` step headings. */
export const RESEARCH_READ = Object.freeze({ results: 8, words: 300, steps: 3 });

/** A figure below this is not one a reader would look for a source for:
 *  single digits are ordinals, list counts and prices, and holding them to a
 *  source would fail every draft that says "three steps". */
export const REGISTER_FLOOR = 10;

/** The results a buyer's asking shows as, where no volume is measured: one "People also ask", or this many results. */
export const ASKED_DEMAND_RESULTS = 3;

/** When a draft's row is taken back from a dead run: longer than a run's `write` → `review` gap, its step retries and its queue included, so a live run's row is not taken. */
export const DRAFT_RUN_FLOOR_MS = 2 * 60 * 60_000;

/** What the FAQ tool's one call reads of a website. */
export const TOOL_FAQ = Object.freeze({ chars: 18_000 } as const);

/** The free first page (SPEC §2). `pages`: the most of a site read. `chars`: the text of them read for its question, and kept
 *  for a retry; a site with more is read in a part of each page. `sentenceChars`: what is read of a visitor's own words. `writeChars`: the text the
 *  writer is handed, `answeringShare` of it for the pages the answer was found on. `chatGptMs`: how long ChatGPT is waited for.
 *  `questions` are asked for of a website and `toldQuestions` of a visitor's own words; `againChars`: the text read when none of the first was open, so that a page
 *  from their words and its fix still fit the page's cents. `answerWords`: a short answer over this many is sent to the page's fix. */
export const FIRST_PAGE = Object.freeze({ pages: 20, chars: 70_000, sentenceChars: 1000, writeChars: 24_000, answeringShare: 0.75, chatGptMs: 60_000, questions: 10, toldQuestions: 3, againChars: 35_000, answerWords: 90 } as const);
