// SPEC.md §2 Rules ("The scan builds the site profile") · §12 — "a purpose per page", over the
// closed set in `types.ts`.
//
// **Deterministic, total, and free.** One purpose per page, decided from the page's own address and
// its two headings. No model call: the profile is bounded to one inference call for the voice
// summary, and a classification that spent a second one would put the 12¢ free ceiling in reach of
// a hundred pages. A rule table is also the arm a customer can argue with — a page filed as `blog`
// is filed that way because its path says `/blog/`, not because a model felt it.
//
// **The address outranks the words.** A site's own URL is the strongest
// statement of what a page is for: `/pricing` is the pricing page whatever
// its `<title>` says, and a marketing `<h1>` that opens "Pricing that
// scales" on a features page is exactly the mistake path-first avoids. The
// headings are consulted only where the path says nothing — a slug-only
// CMS address (`/p/9f2a`), or a root-level page named for the product.
//
// **`other` is the honest arm, never a dustbin for a miss.** The home page
// is `other` on purpose: it is the whole site's front door and claiming it
// as `product` or `about` would put a false row in the inventory that
// cross-linking (§7) would then link to as if it were a product page.
import { pageHeadingPhrases, pagePathWords, type PageKind } from "@/lib/locale/language";
import type { PagePurpose } from "./types";

/** Path tokens, in the order they are tested. A page whose address carries
 *  one of these anywhere in its path takes that purpose; earlier rows win,
 *  so `/legal/pricing-terms` is `legal` (it is a legal document about
 *  pricing, not the pricing page) and `/blog/how-our-pricing-works` is
 *  `blog` (a post, not the pricing page).
 *
 *  Ordered most-specific first: the two arms a visitor reaches for by name
 *  (legal, contact) before the three commercial ones, and the editorial
 *  arm before the two that describe the product, because a post about a
 *  feature is a post. */
const ENGLISH_PATHS: readonly { purpose: PagePurpose; tokens: readonly string[] }[] = [
  {
    purpose: "legal",
    tokens: [
      "legal", "privacy", "privacy-policy", "privacy-notice", "legal-notice", "accessibility-statement", "terms", "imprint", "impressum", "cookies", "cookie-policy",
      "gdpr", "dpa", "data-protection", "disclaimer", "eula", "licence", "license",
    ],
  },
  { purpose: "contact", tokens: ["contact", "contact-us", "support", "help", "get-in-touch"] },
  { purpose: "pricing", tokens: ["pricing", "price", "prices", "plans", "plan", "cost"] },
  { purpose: "about", tokens: ["about", "about-us", "company", "team", "our-story", "story", "mission"] },
  { purpose: "blog", tokens: ["blog", "news", "articles", "article", "posts", "post", "insights", "resources", "stories", "newsroom", "press"] },
  { purpose: "features", tokens: ["features", "feature", "capabilities", "how-it-works", "why", "platform", "tour"] },
  { purpose: "product", tokens: ["product", "products", "solutions", "solution", "use-cases", "use-case", "integrations", "integration", "apps", "modules", "services", "service"] },
];

/** Heading phrases, consulted only where the path decided nothing. Matched
 *  against the title and the `h1` together, lower-cased, as whole words —
 *  so "About" matches "About us" and "About ReachKit" but not "roundabout".
 *  Same precedence as the path table, and the same reason for it. */
const ENGLISH_HEADINGS: readonly { purpose: PagePurpose; phrases: readonly string[] }[] = [
  { purpose: "legal", phrases: ["privacy policy", "privacy notice", "terms of service", "terms and conditions", "terms of use", "legal notice", "imprint", "impressum", "cookie policy"] },
  { purpose: "contact", phrases: ["contact us", "contact", "get in touch", "talk to us", "support"] },
  { purpose: "pricing", phrases: ["pricing", "prices", "our plans", "plans and pricing", "what it costs"] },
  { purpose: "about", phrases: ["about us", "about", "our story", "our team", "who we are", "our mission"] },
  { purpose: "blog", phrases: ["blog", "news", "press release", "case study"] },
  { purpose: "features", phrases: ["features", "how it works", "capabilities", "what you get"] },
  { purpose: "product", phrases: ["integrations", "use cases", "solutions", "our services"] },
];

/** Path words of a page that books or quotes, read here and on the home page's own links (`main-site.ts`). */
export const BOOK_PATHS = ["book", "booking", "bookings", "book-now", "book-online", "appointment", "appointments", "book-an-appointment",
  "book-a-demo", "book-a-call", "book-a-meeting", "book-a-consultation"] as const;
export const QUOTE_PATHS = ["quote", "get-a-quote", "request-a-quote", "free-quote", "estimate", "free-estimate", "request-an-estimate"] as const;

/** Where a customer reaches the business, nearest words first: its contact page, and its booking or quote page. */
const REACH_PATHS = {
  contact: pagePathWords("contact", ["contact", "contact-us", "get-in-touch"]),
  book: [
    ...pagePathWords("book", [...BOOK_PATHS, "book-a-table", "reservation", "reservations", "reservierung", "reservierungen", "tischreservierung"]),
    ...pagePathWords("quote", QUOTE_PATHS),
  ],
} as const;

/** How near a page's own address names it as one of those pages, 0 the nearest; -1 where it does not. The address
 *  alone: "Contact lenses" in a title is what a shop sells. */
export function reachRank(url: string, kind: keyof typeof REACH_PATHS): number {
  return REACH_PATHS[kind].indexOf(pathSegments(url).at(-1) ?? "");
}

/**
 * The one purpose this page carries. Total: every input returns a member
 * of the closed set, and an address that will not parse is `other` rather
 * than a throw — the crawl only ever hands this URLs it fetched, and a
 * classification is never the reason a pass fails.
 */
// Each supported language's own words for the same pages (`src/lib/locale/language/`), read beside
// the English ones.
const PATH_RULES = ENGLISH_PATHS.map((rule) => ({ purpose: rule.purpose, tokens: pagePathWords(rule.purpose as PageKind, rule.tokens) }));
const HEADING_RULES = ENGLISH_HEADINGS.map((rule) => ({
  purpose: rule.purpose,
  phrases: pageHeadingPhrases(rule.purpose as PageKind, rule.phrases),
}));

export function derivePurpose(a: { url: string; title: string; h1: string }): PagePurpose {
  const segments = pathSegments(a.url);

  // The home page: no segments at all. Its purpose is `other` — see the
  // header. Decided before the tables so a root address can never pick up
  // a token from a query-shaped path.
  if (segments.length === 0) return "other";

  for (const rule of PATH_RULES) {
    if (rule.purpose === "legal" ? isLegal(segments, rule.tokens) : segments.some((segment) => rule.tokens.includes(segment))) return rule.purpose;
  }

  const headings = `${a.title} ${a.h1}`.toLowerCase();
  const field = segments.some((segment) => FIELDS.has(segment));
  for (const rule of HEADING_RULES) {
    // A page whose address already read as a field of law is not made legal by that field's name in its title.
    if (rule.phrases.some((phrase) => !(field && FIELDS.has(phrase)) && containsPhrase(headings, phrase))) return rule.purpose;
  }

  return "other";
}

/** Legal words that also name a field of law a firm sells (`/data-protection-law`, `/legal-services`) or a bakery's
 *  cookies: legal only as the whole segment, and only where `isLegal` finds nothing sold above it. */
const FIELDS = new Set(["legal", "privacy", "data-protection", "gdpr", "dpa", "license", "licence", "cookies", "datenschutz", "rechtliches"]);

/** A document's own name among a segment's words: `agb-wertgutschein`, `affiliate-terms`, `privacy-policy`. */
function legalInside(segment: string, tokens: readonly string[]): boolean {
  const words = `-${segment.replace(/[_.]/g, "-")}-`;
  return tokens.some((token) => !FIELDS.has(token) && words.includes(`-${token}-`));
}

/** Sections a site files its legal pages under, beside its legal, about and contact ones. */
const LEGAL_SECTIONS = new Set(["pages", "page", "policies", "policy", "info", "information", "site", "website", "home", "service"]);
const LANGUAGE_RE = /^[a-z]{2}(?:[-_][a-z]{2,4})?$/;

/** Whether an address is a legal document's. A field of law or a bakery's cookies under any other section
 *  (`/practice-areas/privacy`, `/collections/cookies`) is what the site sells, and so is a page below `/cookies`. */
function isLegal(segments: readonly string[], tokens: readonly string[]): boolean {
  if (segments.some((segment) => legalInside(segment, tokens))) return true;
  const holdsLegal = (segment: string): boolean =>
    LANGUAGE_RE.test(segment) || LEGAL_SECTIONS.has(segment) ||
    PATH_RULES.some((rule) => (rule.purpose === "about" || rule.purpose === "contact") && rule.tokens.includes(segment));
  const first = segments.findIndex((segment) => !holdsLegal(segment) || FIELDS.has(segment));
  const word = segments[first];
  return word !== undefined && FIELDS.has(word) && (word !== "cookies" || first === segments.length - 1);
}

/** The path's own segments, lower-cased, empties dropped. A URL that does
 *  not parse yields none, which lands on `other`. */
function pathSegments(url: string): readonly string[] {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return [];
  }
  return parsed.pathname
    .toLowerCase()
    .split("/")
    .map((segment) => segment.replace(/\.(?:html?|php|aspx?)$/, ""))
    .filter((segment) => segment.length > 0);
}

/** Whole-phrase match: the phrase must sit on word boundaries, so "about"
 *  does not match "roundabout" and "plan" does not match "planet". */
function containsPhrase(haystack: string, phrase: string): boolean {
  const at = haystack.indexOf(phrase);
  if (at < 0) return false;
  const before = at === 0 ? " " : haystack[at - 1] ?? " ";
  const afterIndex = at + phrase.length;
  const after = afterIndex >= haystack.length ? " " : haystack[afterIndex] ?? " ";
  return !isWordChar(before) && !isWordChar(after);
}

function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch);
}
