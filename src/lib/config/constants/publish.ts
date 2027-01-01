// src/lib/config/constants/publish.ts — the veto, destinations, the hosted blog and who reads it. Imports nothing.

/** SPEC §0 and §7: "Default 24 h; range 1-7 days; never zero for a customer; the owner's own sites take 0 h."
 *  `minDays` is never 0, so no save chooses it; the owner's 0 h comes from `OWNER_EMAILS` in `publish/attempt/window.ts`. */
export const VETO = Object.freeze({
  defaultHours: 24, minDays: 1, maxDays: 7,
} as const);

/** SPEC §6 measure (d) and §7 — the three closed lists behind "pages fetched
 *  by an answer engine for a user's question, and visitors arriving from one,
 *  counted by day, page and engine".
 *
 *  **Beside `AI_READER_AGENTS`, never inside it.** That list is read by
 *  the blocked-readers count, the paste block and the score; adding a
 *  name to it would change a score and a site-issue count. These are a
 *  different question — not "may an engine read this site" but "did one
 *  read this page, and why" — so they are their own pins and the one
 *  overlap (the three search indexers) is spelled here again rather than
 *  sliced out of a list that means something else.
 *
 *  **Three kinds, and only two of them are progress.** A *user fetcher* is
 *  an engine going to the page because a person asked it something; a
 *  *search indexer* is an engine building the index it answers from. §6(d)
 *  is explicit that "training crawlers are not progress and are not shown",
 *  so `AI_TRAINING_CRAWLERS` exists to be *excluded* by name rather than by
 *  omission — a token that matches it is never counted, whatever else the
 *  agent string also says.
 *
 *  Each token maps to the engine a customer knows it by; the engine names
 *  are internal handles, and every word drawn on the card is a registry key.
 *
 *  The user-triggered fetchers: an engine fetching the page because a
 *  person asked it a question. */
export const AI_ANSWER_FETCHERS = Object.freeze({
  "ChatGPT-User": "chatgpt",
  "Perplexity-User": "perplexity",
  "Claude-User": "claude",
} as const);

/** The search indexers: an engine building the index its answers are drawn
 *  from. All three are also in `AI_READER_AGENTS`, which asks a different
 *  question of them. */
export const AI_SEARCH_INDEXERS = Object.freeze({
  "OAI-SearchBot": "chatgpt",
  "PerplexityBot": "perplexity",
  "Claude-SearchBot": "claude",
} as const);

/** Excluded by name, never by omission: a hit whose agent carries one of these is not counted at
 * all. §6(d): "training crawlers are not progress and are not shown." SPEC §9 reads the same list:
 * a site that blocks one has opted out of training, which is never an issue. Google-Extended is a
 * robots token only and never appears in a request's agent string. */
export const AI_TRAINING_CRAWLERS = Object.freeze([          // SPEC §9
  "GPTBot", "ClaudeBot", "Google-Extended",
] as const);

/** Where a visitor came from, when the referrer or `utm_source` says an AI
 *  app. Hosts are matched as the host itself or a subdomain of it, so
 *  `www.perplexity.ai` is Perplexity and `perplexity.ai.example.com` is
 *  not. This is the "at least" half of the card: most AI apps send no
 *  referrer at all, and the sentence beside the figure says so. */
export const AI_REFERRER_HOSTS = Object.freeze({
  "chatgpt.com": "chatgpt",
  "perplexity.ai": "perplexity",
  "gemini.google.com": "gemini",
  "copilot.microsoft.com": "copilot",
  "claude.ai": "claude",
} as const);

/** The same five, as the `utm_source` values an AI app appends when it
 *  sends no referrer. Lower-cased at the comparison, never here. */
export const AI_REFERRER_SOURCES = Object.freeze({
  chatgpt: "chatgpt",
  perplexity: "perplexity",
  gemini: "gemini",
  copilot: "copilot",
  claude: "claude",
} as const);

/** The card's own window ("Last 7 days") and how long a day's counts are kept. Four weeks is the
 * rolling window every other AI-answer measure on this screen is read over (`ANSWER_RATE_WEEKS`),
 * so the roll-up outlives the card's week by enough to answer a month and no longer. Retention is
 * enforced by the writer, in the same statement that counts a hit — see `record_publication_read`. */
export const BLOG_READS_WINDOW_D = 7 as const;
export const BLOG_READS_RETENTION_W = 4 as const;
/** How long each hosted page's weekly counts are kept: 13 months, as the privacy notice and DPA say. */
export const BLOG_WEEKS_KEPT_W = 57 as const;

/** The business's own links a hosted page counts a click on, each named in the ping it sends: the main site, the primary
 *  action and an in-body link to the business's own domain. */
export const ONWARD_CLICK_ACTIONS = Object.freeze(["site", "book", "quote", "call", "link"] as const);

/** The one switch for onward clicks: off, no page asks for a ping, none is counted and no screen or mail draws a click. */
export const ONWARD_CLICKS_COUNTED = true as boolean;

/** The search crawlers a hosted page counts, by the token each engine
 *  documents for its agent string. An agent claiming one is counted only from
 *  an address inside that engine's published ranges (`SEARCH_CRAWLER_RANGES`):
 *  the agent string is free text, the address is not. Case-sensitive, as the
 *  AI tokens above are. */
export const SEARCH_CRAWLERS = Object.freeze({
  Googlebot: "google",
  bingbot: "bing",
} as const);

/** The search hosts a hosted page's visitor counts as coming from, matched
 *  exactly on the `Referer` host — no suffix or substring, so
 *  `google.evil.example` and `mail.google.com` are not search. Google's own
 *  list of its search domains (https://www.google.com/supported_domains). */
const GOOGLE_SEARCH_TLDS = `
  com ad ae com.af com.ag al am co.ao com.ar as at com.au az ba com.bd be bf bg com.bh bi
  bj com.bn com.bo com.br bs bt co.bw by com.bz ca cd cf cg ch ci co.ck cl cm cn com.co
  co.cr com.cu cv com.cy cz de dj dk dm com.do dz com.ec ee com.eg es com.et fi com.fj fm
  fr ga ge gg com.gh com.gi gl gm gr com.gt gy com.hk hn hr ht hu co.id ie co.il im co.in
  iq is it je com.jm jo co.jp co.ke com.kh ki kg co.kr com.kw kz la com.lb li lk co.ls lt
  lu lv com.ly co.ma md me mg mk ml com.mm mn com.mt mu mv mw com.mx com.my co.mz com.na
  com.ng com.ni ne nl no com.np nr nu co.nz com.om com.pa com.pe com.pg com.ph com.pk pl pn
  com.pr ps pt com.py com.qa ro ru rw com.sa com.sb sc se com.sg sh si sk com.sl sn so sm
  sr st com.sv td tg co.th com.tj tl tm tn to com.tr tt com.tw co.tz com.ua co.ug co.uk
  com.uy co.uz com.vc co.ve co.vi com.vn vu ws rs co.za co.zm co.zw cat`.trim().split(/\s+/);
export const SEARCH_REFERRER_HOSTS: Readonly<Record<string, (typeof SEARCH_CRAWLERS)[keyof typeof SEARCH_CRAWLERS]>> = Object.freeze(
  Object.fromEntries(GOOGLE_SEARCH_TLDS.map((tld): [string, "google"] => ["google." + tld, "google"]))
);

/** Where each engine publishes its crawler's addresses, as JSON
 *  `{ prefixes: [{ ipv4Prefix } | { ipv6Prefix }] }` (Google, "Verifying
 *  Googlebot"; Bing, "Verifying Bingbot"). Read at most once a day per process. */
export const SEARCH_CRAWLER_RANGES = Object.freeze({
  google: "https://developers.google.com/static/search/apis/ipranges/googlebot.json",
  bing: "https://www.bing.com/toolbox/bingbot.json",
} as const);
export const SEARCH_CRAWLER_RANGES_TTL_H = 24 as const;

/** Where each fetcher's vendor publishes its addresses, in the same `prefixes` shape, by kind and engine (OpenAI "Overview
 *  of OpenAI crawlers", Perplexity "Perplexity Crawlers", Anthropic "Does Anthropic crawl data from the web", one list for
 *  all its crawlers). A claimed fetcher is counted only from one, so an engine without a list here does not compile. */
export const AI_FETCHER_RANGES = Object.freeze({
  answer_fetch: { chatgpt: "https://openai.com/chatgpt-user.json", perplexity: "https://www.perplexity.ai/perplexity-user.json", claude: "https://claude.com/crawling/bots.json" },
  index_fetch: { chatgpt: "https://openai.com/searchbot.json", perplexity: "https://www.perplexity.ai/perplexitybot.json", claude: "https://claude.com/crawling/bots.json" },
} as const);

/** Search Console's limit of properties per account (Google, "Usage
 *  limits"). The pool hands a new host to the first account below it. */
export const GSC_PROPERTIES_PER_ACCOUNT = 1000 as const;

/** URL Inspection: pages of one property asked at once, and how long after its step began the last page is asked. At about 6 s an
 *  answer that is some 50 a minute, inside Google's 600 a minute and 2,000 a day for one property, and it leaves the rest of the
 *  platform's 300 s for the answers in flight (15 s at most) and the writes. */
export const GSC_INSPECT = Object.freeze({ atOnce: 5, askMs: 200_000 } as const);

/** The window impressions and the best place are read over, ending the
 *  day the pass runs: the four weeks every other measure on Overview uses
 *  (`ANSWER_RATE_WEEKS`). Search Console's newest days are still filling,
 *  which a sum over four weeks absorbs. */
export const SEARCH_READING_WINDOW_D = 28 as const;

/** A founder's own Search Console: how long a sign-in may take, the page × query rows asked of one property, and the searches kept. */
export const GOOGLE_CONNECTION = Object.freeze({ attemptMs: 15 * 60_000, rows: 5000, kept: 200 } as const);

/** The dates up to and including the reading's own in which Search Console must have shown a page for its own search before its
 *  place is this week's. Google's newest 2–3 are still filling. */
export const SEARCH_SHOWN_LATELY_D = 7 as const;

/** Days after going live a hosted page Google has still not crawled is announced again, once, and listed in the owner digest. */
export const UNCRAWLED_AFTER_D = 7 as const;

/** Google starts a new property's data "in a few days" and Search Analytics lags 2–3 days more, so a property younger than this is asked for URL Inspection only. */
export const PROPERTY_NEW_D = 4 as const;

/** SPEC §7: how long a cached hosted article may take to its first byte,
 *  read by `scripts/smoke.sh` from where it runs. A text page's largest paint
 *  is mostly this and its fonts.
 *  @public */
export const HOSTED_TTFB_BUDGET_MS = 1000 as const;
/** And how many fonts a hosted page may preload (the same rule). @public */
export const HOSTED_FONT_PRELOADS = 2 as const;
/** How long each route may take to its first byte, read by `scripts/smoke.sh`
 *  from where it runs: the run's first request (cold, right after a deploy)
 *  and the fastest of three after it (warm). Red on production, a warning
 *  elsewhere; lowered only once a cut is measured in production.
 *  @public */
export const FIRST_BYTE_BUDGET_MS = Object.freeze({
  coldLandingMs: 2200,
  coldPricingMs: 2200,
  coldSigninMs: 2200,
  coldAppMs: 1200,
  coldHealthMs: 1500,
  warmPageMs: 300,
  warmHealthMs: 500,
} as const);

// Publishing, destinations and verification
export const PUBLISH_RETRY_BACKOFF_MIN = Object.freeze([5, 30, 180] as const);
/** A publish tried to exhaustion is re-attempted once a day for this long, then it is critical. */
export const DELIVERY_REATTEMPT_DAYS = 7 as const;
/** How long a destination must have needed reconnecting before the one
 *  breakage mail is due (§9: "has needed reconnecting for 24 hours"). */
export const DESTINATION_BREAKAGE_MAIL_DELAY_H = 24 as const;
/** How long a right record may wait for its secure connection before the owner is told. */
export const ADDRESS_SECURING_ALERT_H = 24 as const;
/** How long the project's domain list stands before one hostname is asked
 *  about again (SPEC §5: the hostname is added "on save … and the certificate
 *  is automatic once the CNAME resolves"). The health pass reaches every
 *  waiting host, so without a window each pass is one vendor call per
 *  host. An hour is the coarsest window that still heals a save made
 *  while the vendor was unreachable on the same day the founder made it. */
export const DESTINATION_HOSTNAME_RECHECK_H = 1 as const;     // SPEC §5
/** The shortest gap between two vendor calls a founder's own "check
 *  connection" press may make for one site. A press asks the vendor now
 *  rather than waiting out `DESTINATION_HOSTNAME_RECHECK_H`, so it needs its
 *  own floor or the button becomes a way to call the Domains API in a loop.
 *  Half a minute is longer than a double-click or a second tab and shorter
 *  than the time it takes to edit a DNS record and come back. A press inside
 *  it is told when it may ask again — never handed an old answer as a new
 *  one. */
export const DESTINATION_HOSTNAME_CHECK_FLOOR_S = 30 as const; // SPEC §5

/** `userAgent` is our own token, never customer copy: it is not one of the
 *  named AI agents, and impersonating one would be a false statement to a
 *  server we are measuring. */
export const VERIFY = Object.freeze({
  coverageFloor: 0.95,
  userAgent: "ReachKitVerify/1.0 (+https://reachkit.app)",     // userAgent is a machine token, not customer copy
  /** How many sitemap documents one page's check may read before it stops
   *  and reports that it could not read the site's sitemap. A sitemap index
   *  names further documents, and following them without a bound turns one
   *  page's check into an unbounded crawl of a site ReachKit does not serve.
   *  Five covers the robots-declared documents plus the two conventional
   *  addresses on every shape of site this check has to read; a site that
   *  needs more is reported as unread for that one page. */
  sitemapMaxDocuments: 5,
} as const);
/** A published page's live check falls due this long after the publish. Its own number:
 *  no other 24-hour window moves with it. */
export const PUBLISH_VERIFY_DELAY_H = 24 as const;            // BUILD §11

// ── Setup's destination card — BUILD §4.3 (§9's hosted CMS)
/** §9: "**Hosted CMS:** `content.{customer-domain}` by CNAME → our edge route
 *  serves static-rendered pages by Host header." The label, never the record,
 *  which is `src/lib/publish/setup/cards.ts`'s. The target the record points
 *  at is `HOSTED_EDGE_CNAME_TARGET`, an env binding, because it differs per
 *  deployment; this label does not. */
export const HOSTED_SUBDOMAIN_LABEL = "content" as const;     // BUILD §4.3

/** A hosted host connected before this instant keeps the shared edge as its record value, so no live customer changes
 *  DNS; one connected from it on names its own site's edge. Set at or after the deploy that ships it. */
export const HOSTED_SITE_EDGE_FROM = "2026-11-24T00:00:00.000Z" as const;

// ── Publishing, the veto leaf — BUILD §9
/** The whole of one delivery attempt, bounded. Distinct from the egress
 *  seam's per-request bound (BUILD §6.4: 8 s default, 15 s hard maximum),
 *  which bounds one byte-stream toward one customer URL: an adapter may
 *  make several requests, and this is
 *  the bound on all of them together, so a destination that answers every
 *  request slowly cannot hold a publish attempt open indefinitely. 20 s is
 *  above the per-request hard maximum, so a single slow request still fails
 *  on its own bound and is reported as itself, and low enough that a held
 *  attempt is retried within the first backoff step
 *  (`PUBLISH_RETRY_BACKOFF_MIN[0]`, 5 minutes). */
export const PUBLISH_DELIVER_TIMEOUT_MS = 20_000 as const;   // BUILD §9
/** A page still `publishing` this long after its claim has no attempt left alive: every attempt runs inside the jobs
 *  route's 300 s `maxDuration`, so 15 minutes never takes over a slow one. */
export const PUBLISH_CLAIM_STALE_MIN = 15 as const;          // BUILD §9

// ── The hosted edge — BUILD §9
/** ReachKit's own domain, the one place the spelling lives. No customer
 *  content is served under it: a draft is read on the app host, never at a
 *  `{slug}.reachkit.app` address.
 *
 *  It is **not** `NEXT_PUBLIC_APP_URL`'s host and never derived from it:
 *  the app's own address is a per-deployment binding, while this domain is
 *  the product's own name and the same in every deployment. */
export const PREVIEW_HOST_SUFFIX = "reachkit.app" as const;   // BUILD §9

/** 30 days after a departed customer's paid-through date ReachKit stops
 *  serving their hosted pages, and every address that served one returns
 *  410 Gone rather than a page, a redirect or a not-found; a deleted
 *  account's pages stop at the moment of deletion.
 *
 *  Deliberately **not** `REPORT_REMOVED_STATUS`, which holds the same number
 *  and bounds a different thing: that one is the report address's answer
 *  after a written removal request, and the two move independently. */
export const HOSTED_GONE_STATUS = 410 as const;               // BUILD §9
/** A hosted host whose rows could not be read: nothing served, and crawlers retry a 503 where they drop a 4xx. */
export const HOSTED_UNAVAILABLE_INIT = { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "120" } };

// ── The Markdown renderer — BUILD §9 · §4.6
/**
 * The schemes a draft's link may address, and the whole of the renderer's
 * address policy (`src/lib/publish/render/markdown.ts`).
 *
 * **An allowlist, never a blocklist.** A blocklist of dangerous schemes is
 * always one scheme behind — `javascript:` is the one everybody names and
 * `data:`, `vbscript:` and the next one nobody has written down are the
 * reason the list is closed the other way round. A link whose scheme is not
 * one of these renders as its own label, in plain text: the words the
 * customer wrote survive and the address does not become clickable.
 *
 * It is pinned here rather than left inside the renderer because it decides
 * what publishes onto a customer's own domain, and because it is read in
 * two directions — the renderer vets an address against it, and a test
 * asserts a scheme outside it never reaches an `href`.
 *
 * `/` is on it because a draft may link within the site it is published to;
 * every other member names a scheme a reader's browser will open as a
 * document or a mail, and nothing that executes.
 */
export const MARKDOWN_LINK_SCHEMES = Object.freeze([
  "http://",
  "https://",
  "mailto:",
  "/",
] as const);

/** How far a chain of moved pages is followed: at one retarget per §6's 30 days, a longer chain of moves is years old. */
export const MOVES_FOLLOWED = 8;

/** The days a page's read counts are kept, and so the most a page's visits line can claim. */
export const READS_KEPT_D = BLOG_READS_RETENTION_W * 7;

/** The window a page's visits are read over: its own constant, never the retention's, which also sets three other windows. */
export const VISITS_WINDOW_D = 28;

/** How long a hosted page's meta description is (SPEC §7): a search result shows about this much,
 * and a shorter one is replaced by a snippet. */
export const META_DESCRIPTION = Object.freeze({ min: 120, max: 155 } as const);
/** Past these, Google commonly cuts a title or a description in a result. */
export const RESULT_TITLE_MAX = 60;
export const RESULT_DESCRIPTION_MAX = 160;
