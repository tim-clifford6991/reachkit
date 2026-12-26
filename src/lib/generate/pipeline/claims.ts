// The research claims a page may cite: which are admitted, and in what order.
import type { z } from "zod";
import { DATED_AFTER_DAYS, RESEARCH } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import { topicWords } from "@/lib/opportunities/intent";
import { escapeRegExp } from "@/lib/regexp";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { derivePurpose } from "@/lib/site-profile/purpose";
import type { CLAIMS_SCHEMA } from "./claims-read";
import { PRICE_RE } from "../price";
import { datesOf, eventDate, type ClaimDates } from "./dated";
import type { ReadPage } from "./read-page";
import type { MarketFact, Wanted } from "./research";
import { TIERS, type SourceTier } from "./source-tier";

export type { ClaimDates } from "./dated";

/** Quotation marks and whitespace are not a different claim. */
export const squash = (text: string): string =>
  text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

const YEAR_RE = /\b(?:19|20)\d{2}\b/g;

/** The year a statistic's data is from: the one the model read, else the
 *  latest year the quotation itself names. `null` for a claim with no figure
 *  besides a year — a date is not a statistic. */
export function statisticYear(quote: string, stated: number | null): number | null {
  if (!/\d/.test(quote.replace(YEAR_RE, ""))) return null;
  if (stated !== null) return stated;
  const years = [...quote.matchAll(YEAR_RE)].map((match) => Number(match[0]));
  return years.length === 0 ? null : Math.max(...years);
}

/** What a buyer asks of the terms before paying, which often stands past the words a page is read to. */
export const TERMS_RES = [/\b(?:trial|probe(?:zeit|abo|monat)|testphase)/i, /refund|money.back|guarantee|erstatt|geld.zurück|garantie/i, /cancel|kündig|stornier/i, /\b(?:tax(?:es)?|vat|mwst|mehrwertsteuer)\b/i];

/** What a buyer sets beside a competitor's terms, before what only shares the target's words: the business's own prices,
 *  trial, refund and cancelling, then the counts its home, pricing and how-it-works pages state. At most `most`. */
export function buyingFacts<T extends { fact: { passage: string; url: string }; report?: true }>(facts: readonly T[], most: number): T[] {
  const terms = facts.filter(({ fact, report }) => report !== true && (PRICE_RE.test(fact.passage) || TERMS_RES.some((term) => term.test(fact.passage))) && onOffer(fact.url));
  const counts = facts.filter((sourced) => sourced.report !== true && /\d/.test(sourced.fact.passage) && onOffer(sourced.fact.url) && !terms.includes(sourced));
  return [...terms, ...counts].slice(0, most);
}
const onOffer = (url: string): boolean => (URL.canParse(url) && new URL(url).pathname === "/") || ["pricing", "features"].includes(derivePurpose({ url, title: "", h1: "" }));

const RIVAL_KIND = { price: "rival_pricing", product: "rival_features" } as const;

/** The claims the model returned that are on their page word for word, at most
 * `RESEARCH.claimsPerPage` a page. A claim off a rival's own page is kept as what it states — its
 * price, or what the product does — and is not kept where it states neither. */
export function admittedClaims(
  claims: readonly (Omit<z.infer<typeof CLAIMS_SCHEMA>["claims"][number], "ownFinding"> & { ownFinding?: boolean; eventOn?: string | null })[],
  pages: readonly (ReadPage & Wanted)[],
  today: Date,
  rivals: readonly string[] = [], judged: z.infer<typeof CLAIMS_SCHEMA>["pages"] = []
): MarketFact[] {
  const out: MarketFact[] = [];
  const perPage = new Map<string, number>();
  for (const claim of claims) {
    const page = pages[claim.page - 1];
    const passage = squash(claim.quote);
    if (page === undefined || passage.length < 20 || passage.length > 400) continue;
    if (!squash(page.text).includes(passage)) continue;
    if (out.some((fact) => fact.passage === passage)) continue;
    const kind = page.product === undefined ? page.kind : claim.about === "other" ? undefined : RIVAL_KIND[claim.about];
    if (kind === undefined) continue;
    // A plan is the page's own words, or the claim is not kept — a plan the page does not name is
    // one nobody can check.
    const plan = (claim.plan ?? null) === null ? null : squash(claim.plan!);
    if (page.product !== undefined && plan !== null && (plan === "" || !squash(page.text).toLowerCase().includes(plan.toLowerCase()))) continue;
    const about = page.product === undefined ? aboutRival(passage, claim.rival ?? null, rivals) : undefined;
    const held = perPage.get(page.url) ?? 0;
    if (held >= RESEARCH.claimsPerPage) continue;
    perPage.set(page.url, held + 1);
    const label = judged.find((each) => each.page === claim.page), judgement = { ...(label === undefined ? {} : { source: label.source, onSubject: label.onSubject }), ...(claim.ownFinding === undefined ? {} : { ownFinding: claim.ownFinding }) };
    out.push({
      url: page.url,
      title: page.title,
      readAt: new Date(page.readAt),
      passage,
      kind,
      ...(page.product === undefined ? {} : { product: page.product, plan }),
      ...(about === undefined ? {} : { about, plan }),
      ...aged({ ...datesOf(page), passage, timeliness: timeliness(claim.about, page.kind, passage), eventOn: eventDate(claim.eventOn, page, passage) }, claim.year),
      ...(page.source === undefined ? {} : { source: page.source }), ...(Object.keys(judgement).length === 0 ? {} : { judged: judgement }),
    });
  }
  return out;
}

/** The rival a claim read off someone else's page is about: the one the
 *  call named, where it is one of `rivals`, else one the passage names by
 *  its domain or, with its capital, its domain's label: "later" and "square" are also words. */
function aboutRival(passage: string, named: string | null, rivals: readonly string[]): string | undefined {
  const domain = hostOf(named ?? "");
  if (rivals.includes(domain)) return domain;
  return rivals.find((rival) => {
    const label = rival.split(".")[0] ?? "";
    return passage.toLowerCase().includes(rival) || (label.length > 2 && [...passage.matchAll(new RegExp(`(?<![a-z0-9])${label}(?![a-z0-9])`, "gi"))].some(([name]) => name[0] === name[0]!.toUpperCase()));
  });
}

/**
 * **A rival's price, plan or limit is the rival's own to state**: another site's claim about it that states a price
 * or is of one plan is not kept, whether or not the rival's own pages yielded one. Anything else a third party says
 * about it stays, ranked as that page's tier, so an independent comparison reaches the page.
 */
export function ownPagesFirst(facts: readonly MarketFact[]): MarketFact[] {
  const plans = new Map<string, string[]>();
  for (const fact of facts) if (fact.product !== undefined) plans.set(fact.product, [...(plans.get(fact.product) ?? []), ...(fact.plan ? [fact.plan] : [])]);
  const named = (passage: string, plan: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(plan)}(?![\\p{L}\\p{N}])`, "iu").test(passage);
  const priced = (fact: MarketFact): boolean => PRICE_RE.test(fact.passage) || Boolean(fact.plan) || (plans.get(fact.about!) ?? []).some((plan) => named(fact.passage, plan));
  const itsOwn = (fact: MarketFact): boolean => `.${hostOf(fact.url)}`.endsWith(`.${fact.about}`);
  return facts.filter((fact) => fact.product !== undefined || fact.about === undefined || itsOwn(fact) || !priced(fact));
}

const TIMELY_PAGES: ReadonlySet<MarketFact["kind"]> = new Set(["primary", "recent", "rival_pricing", "rival_features"]);

/** Whether a claim can go out of date, in code so the claims call writes nothing more: any figure, a year included ("only
 *  through 2021"), a price, what a product does, and anything a platform's own documentation, the news or a rival's own page says. */
function timeliness(about: string, kind: MarketFact["kind"], passage: string): "dated" | "evergreen" {
  return /\d/.test(passage) || about !== "other" || PRICE_RE.test(passage) || TIMELY_PAGES.has(kind) ? "dated" : "evergreen";
}

/** A claim's dates with its age date (SPEC §7): the data year it states, else its page's published day. A modified day
 *  is no age: a header date cannot show the passage is text the update added, and a render stamps one. A stated
 *  year its page's own day falls in is that day; a future year is none. */
export function aged(claim: ClaimDates & { passage: string }, stated: number | null = null): ClaimDates {
  const found = statisticYear(claim.passage, stated), year = (found ?? 0) > new Date().getUTCFullYear() ? null : found;
  const page = claim.publishedAt;
  const ageAt = claim.ageAt ?? (year === null ? page : page?.startsWith(String(year)) ? page : String(year));
  return datesOf({ ...claim, ageAt });
}

/** Days from an age date to `now`; a year counts from its last day, so a year never ages a claim past what it states,
 *  or from its first where the question is whether it is surely newer. */
export function ageDays(ageAt: string | undefined, now: Date, oldest = false): number | null {
  if (ageAt === undefined) return null;
  const at = /^\d{4}$/.test(ageAt) ? Date.UTC(Number(ageAt), oldest ? 0 : 11, oldest ? 1 : 31) : Date.parse(ageAt);
  return Number.isNaN(at) ? null : Math.max(0, Math.floor((now.getTime() - at) / DAY_MS));
}

/** Freshness bands, newest first: three, six and twelve months, then older; undated after them all. */
const BANDS = [92, 183, DATED_AFTER_DAYS, Infinity] as const;
const bandOf = (days: number | null): number => (days === null ? BANDS.length : BANDS.findIndex((most) => days <= most));

type Ranked = ClaimDates & { passage: string; url: string; tier?: SourceTier };
const tierAt = (claim: Ranked): number => TIERS.indexOf(claim.tier ?? "other");

/** A time-sensitive claim with no age date: never a title's figure, the answer box or a takeaway. */
export const undatedTimely = (claim: Ranked): boolean => claim.timeliness === "dated" && aged(claim).ageAt === undefined;

/** The newer dated, time-sensitive claim of the same or a better tier, on half its subject's words,
 * that a time-sensitive claim over twelve months old gives way to. None where it holds its place. */
export function displacedBy<T extends Ranked>(claim: T, claims: readonly T[], now: Date): T | undefined {
  const days = ageDays(aged(claim).ageAt, now);
  if (claim.timeliness !== "dated" || days === null || days <= 365) return undefined;
  const words = topicWords(claim.passage);
  return claims.find((other) => {
    const newer = ageDays(aged(other).ageAt, now, true);
    const shared = [...topicWords(other.passage)].filter((word) => words.has(word)).length;
    return other !== claim && other.timeliness === "dated" && newer !== null && newer < days && tierAt(other) <= tierAt(claim) && shared * 2 >= words.size;
  });
}

/** Newest credible first: each claim aged, an old time-sensitive one dropped only for a newer
 * credible one on its subject, the rest by freshness band in their order. Nothing goes for its
 * date alone. */
export function newestCredible<T extends Ranked>(claims: readonly T[], now: Date): T[] {
  const kept = claims.filter((claim) => displacedBy(claim, claims, now) === undefined).map((claim) => ({ ...claim, ...aged(claim) }));
  return kept.map((claim, at) => ({ claim, at, band: bandOf(ageDays(claim.ageAt, now)) })).sort((a, b) => a.band - b.band || a.at - b.at).map(({ claim }) => claim);
}

/** How old a draft's sources are (`meta.pack.ages`): claims per band, and the cited time-sensitive ones' median and oldest. */
export interface SourceAges {
  bands: { months3: number; months6: number; months12: number; older: number };
  undated: number;
  medianDays: number | null;
  oldest: { url: string; days: number } | null;
}

export function agesOf(claims: readonly Ranked[], now: Date): SourceAges {
  const days = claims.map((claim) => ageDays(aged(claim).ageAt, now));
  const count = (band: number) => days.filter((day) => bandOf(day) === band).length;
  const timely = claims.flatMap((claim, at) => (claim.timeliness === "dated" && days[at] !== null ? [{ url: claim.url, days: days[at]! }] : [])).sort((a, b) => a.days - b.days);
  const middle = timely.length === 0 ? null : (timely[Math.floor((timely.length - 1) / 2)]!.days + timely[Math.ceil((timely.length - 1) / 2)]!.days) / 2;
  return { bands: { months3: count(0), months6: count(1), months12: count(2), older: count(3) }, undated: count(BANDS.length), medianDays: middle, oldest: timely.at(-1) ?? null };
}

/** One claim from each page read in turn, an original's under the page that led to it, so no page is the whole pool. */
export function inTurn(facts: readonly MarketFact[], pages: readonly { url: string }[]): MarketFact[] {
  const queues = pages.map((page) => facts.filter((fact) => (fact.via ?? fact.url) === page.url));
  const out: MarketFact[] = [];
  for (let round = 0; out.length < RESEARCH.briefFacts && queues.some((queue) => queue[round] !== undefined); round++) {
    for (const queue of queues) {
      const fact = queue[round];
      if (fact !== undefined && out.length < RESEARCH.briefFacts) out.push(fact);
    }
  }
  return out;
}
