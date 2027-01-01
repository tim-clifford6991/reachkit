// SPEC §7 — the customer's decisions, applied.
//
// **This file is why nothing in the scan pipeline changed.**
//
// An item removed on Sunday is still gone after Monday's pass, and the obvious way to get that is
// to teach the refresh to check before it writes. That way is wrong twice over: `site_profiles` is
// keyed by *domain* and shared with free scans of the same domain, so one account's corrections
// would reach a stranger's report; and the refresh upserts the row whole, so every future writer
// would have to remember the same check.
//
// So the derived reading is left exactly as it is and the decisions are
// applied here, at read time. A removed item cannot come back, because
// there is no write that could bring it back — the refresh overwrites the
// derived list and this function subtracts the same decision from it again.
// It is a property of the shape rather than a promise about a code path.
//
// Pure: it takes the two readings and returns the third. No database, no clock, no vendor — which
// is what lets the whole behaviour be asserted without a substrate.
import { saysAny } from "@/lib/generate/rules/text";
import type { SiteProfile } from "../types";
import {
  BUSINESS_LISTS,
  type BusinessEdits,
  type BusinessItem,
  type BusinessList,
  type BusinessProfile,
  type QuotableFact,
} from "./types";

/** The market reading this file needs, as its own interface.
 *
 * **Declared here rather than imported from `@/lib/market/questions/profile` on purpose.** That
 * module reaches the language-model seam, and a `import type` from it is still an edge in the
 * module graph that `tests/app/overview/page.test.tsx`'s guard counts — the Overview's own screen
 * was broken that way once. Settings has no business reaching the model either. Three fields,
 * and `./confirmed.ts` fills them off the market in force. */
export interface MarketReading {
  readonly job: string;
  readonly audienceTerms: readonly string[];
  readonly vocabulary: readonly string[];
}

/** Trimmed, and empty strings dropped. The crawl writes what it read, which
 *  on a real site includes a stray blank; a blank item is not a fact about a
 *  business and must never become a row with a remove control on it. */
function clean(values: readonly string[]): string[] {
  return values.map((value) => value.trim()).filter((value) => value !== "");
}

/** Deduplicated, first spelling wins, case-insensitively.
 *
 *  `words` is the union of two readings — the voice's vocabulary and the
 *  market's — and the two overlap heavily by design: both are "the words
 *  this site uses". One list and not two, because a customer looking at
 *  "Words you use" is looking at one fact about their business, and two
 *  lists with the same word in both is two places to remove it from. */
function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** Whether the customer took an item out: the one comparison, so no reading of the site brings a removed item back. */
export function takenOut(removed: readonly string[] | undefined): (text: string) => boolean {
  const keys = new Set(clean(removed ?? []).map((value) => value.toLocaleLowerCase()));
  return (text) => keys.has(text.trim().toLocaleLowerCase());
}

/** The derived members of one list, before any decision is applied. */
function derivedList(
  list: BusinessList,
  profile: SiteProfile | null,
  market: MarketReading | null
): string[] {
  switch (list) {
    case "products":
      return clean(profile?.products ?? []);
    case "claims":
      return clean(profile?.claims ?? []);
    case "audienceTerms":
      return clean(market?.audienceTerms ?? []);
    case "vocabulary":
      return unique(clean([...(profile?.voice?.vocabulary ?? []), ...(market?.vocabulary ?? [])]));
  }
}

/** A value with nothing in it is absent, never an empty string. Keeps the
 *  screen's "we have not read this" arm a single check. */
function stated(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * The confirmed profile: the derived reading with the customer's decisions
 * over it.
 *
 * Two rules:
 *
 *   1. **A removed item stays removed.** It is subtracted from the derived
 *      list every time this runs, so no refresh can restore it.
 *   2. **An added item stays.** It is theirs, it is appended after the
 *      site's own, and nothing derived can displace it. An item they added
 *      that the crawl later reads off the site too is one item, not two —
 *      matched case-insensitively, and shown as the site's, because by then
 *      the site does say it.
 */
export function confirmedProfile(a: {
  profile: SiteProfile | null;
  market: MarketReading | null;
  edits: BusinessEdits;
}): BusinessProfile {
  const { profile, market, edits } = a;

  const lists = Object.fromEntries(
    BUSINESS_LISTS.map((list) => {
      const removed = takenOut(edits.removed[list]);
      const derived = derivedList(list, profile, market).filter((text) => !removed(text));
      const derivedKeys = new Set(derived.map((text) => text.toLocaleLowerCase()));

      const fromSite: BusinessItem[] = derived.map((text) => ({ text, source: "site" }));

      // Rule 2, and its one subtlety: an added item the site now states
      // itself is already above, so it is not repeated here.
      const ours: BusinessItem[] = clean(edits.added[list] ?? [])
        .filter((text) => !removed(text))
        .filter((text) => !derivedKeys.has(text.toLocaleLowerCase()))
        .map((text) => ({ text, source: "yours" }));

      return [list, [...fromSite, ...ours]] as const;
    })
  ) as Record<BusinessList, readonly BusinessItem[]>;

  const ownJob = stated(edits.job);
  const derivedJob = stated(market?.job);
  const job =
    ownJob !== null
      ? { text: ownJob, source: "yours" as const }
      : derivedJob !== null
        ? { text: derivedJob, source: "site" as const }
        : null;

  return {
    job,
    lists,
    pagesRead: profile === null ? null : profile.pagesRead,
    readAt: profile === null ? null : profile.refreshedAt,
  };
}

/**
 * The passages ReachKit may quote, with the customer's switches applied.
 *
 * `pages` is how many pages used each: the same passage on more than one of the site's pages is one
 * fact the site repeats, and a reader deciding whether to let us quote it wants to know that.
 * Counted over the passages as read, so a passage on one page reads "1 page", which is the ordinary
 * case and is stated rather than hidden.
 *
 * The order is grounding's own — the order a brief meets them — so the fact
 * at the top of this list is the fact most likely to be used.
 */
export function quotableFacts(a: {
  facts: readonly { readonly passage: string; readonly url: string }[];
  edits: BusinessEdits;
}): QuotableFact[] {
  const off = new Set(a.edits.factsOff);
  const pages = new Map<string, Set<string>>();
  for (const fact of a.facts) {
    const urls = pages.get(fact.passage) ?? new Set<string>();
    urls.add(fact.url);
    pages.set(fact.passage, urls);
  }

  const out: QuotableFact[] = [];
  const emitted = new Set<string>();
  for (const fact of a.facts) {
    if (emitted.has(fact.passage)) continue;
    emitted.add(fact.passage);
    out.push({
      passage: fact.passage,
      url: fact.url,
      pages: pages.get(fact.passage)?.size ?? 1,
      on: !saysAny(fact.passage, off),
    });
  }
  return out;
}
