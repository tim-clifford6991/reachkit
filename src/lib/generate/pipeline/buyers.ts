// Whom a section of the site sells to, read off its address, and the terms a page for other buyers leaves out:
// a trade section's delivery, price or minimum order is no promise to a home customer.
//
// Pure and deterministic. The pack applies it once, where a page's facts are selected.
import { SHAPES } from "@/lib/locale/language";
import type { PromptProfile } from "../voice/profile-block";
import { withBefore } from "../fact";
import type { SourcedFact } from "./grounding";
import type { PackInputs } from "./pack";

type Buyers = "trade" | "home";

/** The most words of an address that name a section: a longer one is an article's title. */
const SECTION_WORDS_MAX = 4;

/** Whom the section an address stands in is for, by its subdomain or the first part of its path that says; `null` where none does. */
export function sectionBuyers(url: string, domain: string): Buyers | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url), own = domain.toLowerCase().replace(/^www\./, "");
  const sub = hostname.endsWith(`.${own}`) ? hostname.slice(0, -own.length - 1).split(".") : [];
  for (const part of [...sub, ...pathname.split("/")]) {
    const words = safely(part).toLowerCase().replace(/\.\w+$/, "").split(/[-_\s]+/).filter(Boolean);
    if (words.length === 0 || words.length > SECTION_WORDS_MAX) continue;
    if (SHAPES.tradeSection.test(words.join(" "))) return "trade";
    if (SHAPES.homeSection.test(words.join(" "))) return "home";
  }
  return null;
}

function safely(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** Whom a text names as the buyer; `null` where it names neither, or both. */
function buyersNamed(text: string): Buyers | null {
  const trade = SHAPES.tradeBuyers.test(text), home = SHAPES.homeBuyers.test(text);
  return trade === home ? null : trade ? "trade" : "home";
}

const PRICE_RE = /\p{Sc}\s?\d|\d\s?(?:\p{Sc}|(?:eur|gbp|usd)(?!\p{L}))/iu;
const statesTerms = (text: string): boolean => SHAPES.buyingTerms.test(text) || SHAPES.offerTerms.test(text) || PRICE_RE.test(text);
const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));

/** The largest share of a statement's words one of `texts` holds. */
function stated(statement: string, texts: readonly ReadonlySet<string>[]): number {
  const words = [...wordsOf(statement)];
  return words.length === 0 ? 0 : Math.max(0, ...texts.map((text) => words.filter((word) => text.has(word)).length / words.length));
}

interface PageBuyers {
  domain: string;
  searches: readonly string[];
  /** The page of the fact the topic was chosen on. */
  fitUrl: string | null;
  /** Whom the business sells to, as its market or profile says. */
  buyer: string;
}

/** What says whom a page is for. */
export function pageBuyers({ site, opportunity, market, profile }: { site: { domain: string } } & Pick<PackInputs, "opportunity" | "market" | "profile">): PageBuyers {
  const { evidence, targetQuery, absorbedQueries } = opportunity, buyer = (market as { buyer?: unknown } | null | undefined)?.buyer;
  const source = evidence?.family === "write" || evidence?.family === "earn" ? evidence.fitFact?.source : undefined;
  return { domain: site.domain, searches: [targetQuery ?? "", ...absorbedQueries], fitUrl: source?.kind === "page" ? source.url : null, buyer: typeof buyer === "string" ? buyer : (profile?.audience ?? []).join(". ") };
}

/** The facts and profile without the terms of a section for other buyers than the page's. The page's buyer is the one its
 *  searches name, else the one its fit fact's section is for, else the business's own. A statement kept with no address (a
 *  promise, a merged offering's feature) goes where such a section words it more closely than any other page does. */
export function forItsBuyers<T extends { facts: readonly SourcedFact[]; profile: PromptProfile | null }>(a: T, page: PageBuyers): T {
  const reader = buyersNamed(page.searches.join(" ")) ?? (page.fitUrl === null ? null : sectionBuyers(page.fitUrl, page.domain)) ?? buyersNamed(page.buyer);
  const others = (url: string): boolean => (sectionBuyers(url, page.domain) ?? reader) !== reader;
  const base = a.profile?.knowledge;
  const read = [
    ...a.facts.map(({ fact }) => ({ from: fact.url, text: fact.passage })),
    ...(base === undefined ? [] : [...base.differentiators, ...base.proof, ...base.offerings.flatMap((each) => [...each.features, ...each.prices].map((text) => ({ from: each.from, text })))]),
  ];
  const theirs = read.filter((item) => others(item.from)).map((item) => wordsOf(item.text));
  if (theirs.length === 0) return a;
  const ours = read.filter((item) => !others(item.from)).map((item) => wordsOf(item.text));
  const placed = (item: { text: string; from: string }): boolean => !others(item.from) || !statesTerms(item.text);
  const unplaced = (text: string): boolean => !statesTerms(text) || stated(text, theirs) < 0.5 || stated(text, ours) >= stated(text, theirs);
  return {
    ...a,
    facts: withBefore(a.facts.filter(({ fact }) => placed({ text: fact.passage, from: fact.url })), (text, from) => placed({ text, from })),
    profile: a.profile && {
      ...a.profile,
      promises: a.profile.promises.filter(unplaced),
      ...(base === undefined ? {} : { knowledge: {
        ...base,
        // An offering is held under the first page that named it, with what later pages added.
        offerings: base.offerings.map((each) => (others(each.from) ? { ...each, features: each.features.filter((text) => !statesTerms(text)), prices: [] } : { ...each, features: each.features.filter(unplaced), prices: each.prices.filter(unplaced) })),
        differentiators: base.differentiators.filter(placed),
        proof: base.proof.filter(placed),
        questions: base.questions.filter(placed),
      } }),
    },
  };
}
