// SPEC §7 — a page's title, and what it is held to, read off its context pack. The page keeps the title its row was
// planned with; a row with none, or whose title states a figure no source holds, takes its search (`../rules/title.ts`).
import { SHAPES } from "@/lib/locale/language";
import { brandOf } from "@/lib/market/questions/select";
import { namedRivals } from "../rules/rivals";
import { figuresOf as figuresIn } from "../rules/figures";
import { asksQuestion, countedIn, figuresHeld, figureUnowned, names, undated, withoutSerials, type TitleRuleInputs } from "../rules/title";
import { undatedTimely } from "./claims";
import { packStatements, type ContextPack } from "./pack";
import { comparisonTable } from "./table";
import { TEMPLATES } from "../templates";
import { ownCased, pageTitle } from "@/lib/presentation/page-title";

/** The market as the pack carries it (`sites.market`), read defensively:
 *  `searchTerm` is D49's, on a market concluded since it was built, and
 *  `area` is D67's. */
interface PackMarket {
  searchTerm?: unknown;
  rivals?: unknown;
  area?: { place?: { name?: unknown; region?: unknown } | null } | null;
}

const text = (value: unknown): string[] => (typeof value === "string" && value.trim() !== "" ? [value.trim()] : []);
/** The brand of each domain the pack holds; a missing domain names nothing. */
const brands = (...domains: unknown[]): string[] => domains.flatMap(text).map(brandOf);

/** The page the titles are for: its description, and its sections, whose
 *  counts a title may state ("5 tools compared"). */
export interface TitledPage {
  description: string;
  sections?: readonly { key: string; items?: number }[];
}

/** SPEC §7, nothing invented: an offering page for a list-shaped search
 *  leaves out the search's "best" and "top" words the business's own pages
 *  never state. Every other page is left as it is. */
export function unclaimedSuperlatives(pack: Pick<ContextPack, "type" | "target" | "facts" | "pages">): (line: string) => string {
  if (pack.type !== "offering" || !pack.target.searches.some((search) => SHAPES.listicle.test(search.toLowerCase()))) return (line) => line;
  const own = [...pack.facts.map((fact) => fact.passage), ...pack.pages.flatMap((page) => text(page.title))].join("\n");
  const stated = new Set([...own.matchAll(new RegExp(SHAPES.best.source, "giu"))].map((match) => match[0].toLowerCase()));
  return (line) => {
    const kept = line.replace(new RegExp(`${SHAPES.best.source}\\s*`, "giu"), (match) => (stated.has(match.trim().toLowerCase()) ? match : ""));
    return kept === line ? line : kept.replace(/\s{2,}/g, " ").trim().replace(/^\p{Ll}/u, (first) => first.toUpperCase());
  };
}

/** A claim about a rival: off its own page, about it or of one plan; off a comparison, also one naming it or stating a price. */
function rivals(pack: ContextPack): (claim: ContextPack["claims"][number]) => boolean {
  const named = namedRivals(pack.business.rivals ?? [], pack.business.market).flatMap((rival) => [...text(rival.name), brandOf(rival.domain)]).filter((name) => name.length > 2);
  const priced = pack.type !== "listicle";
  return (claim) =>
    claim.product !== undefined || claim.about !== undefined || (claim.plan ?? null) !== null || claim.kind.startsWith("rival_") ||
    (priced && (named.some((name) => names(claim.passage, name)) || /[$€£¥]/.test(claim.passage) || SHAPES.price.test(claim.passage.toLowerCase())));
}

/** A title's figure describes the page, so the business's own words count only on the page that sells them. */
function evidenceOf(pack: ContextPack): string[] {
  // A rival's plan or price line is the rival's, never this page's specific; nor is a figure nobody can date.
  const rival = rivals(pack);
  const claims = pack.claims.filter((claim) => !rival(claim) && claim.secondHand !== true && !undatedTimely(claim)).map((claim) => claim.passage);
  return pack.type === "offering" ? [...pack.facts.map((fact) => fact.passage), ...claims, ...packStatements(pack)] : claims;
}

export function titleRuleFor(pack: ContextPack, page: TitledPage): TitleRuleInputs {
  const market = (pack.business.market ?? {}) as PackMarket;
  const named = Array.isArray(market.rivals) ? market.rivals.flatMap((rival) => text((rival as { name?: unknown } | null)?.name)) : [];
  const domains = brands(...(pack.business.rivals ?? []), ...(pack.products ?? []).map((product) => product?.domain));
  const language = pack.locale?.language ?? "en";
  // The search as it was typed; the target's sentence where the pack holds none.
  const searches = [...text(market.searchTerm), ...pack.target.searches].map(unclaimedSuperlatives(pack));
  // What the page counts out: its options or questions, and its steps.
  const counts = new Map<string, number>();
  for (const section of page.sections ?? []) counts.set(section.key, (counts.get(section.key) ?? 0) + 1);
  const listed = (page.sections ?? []).flatMap((section) => (section.items === undefined ? [] : [section.items]));
  // Issue 1508: what a comparison counts is its table's options, never its
  // baseline.
  const rivalsMin = TEMPLATES[pack.type].blocks.table?.rivals;
  const options = pack.type === "listicle" && rivalsMin !== undefined ? comparisonTable(pack, rivalsMin)?.options.length : undefined;
  // Issue 1552: a search that sets products against each other, or asks for
  // one's alternatives, is answered by the business's own page, so its title
  // names the business, whatever the page's type.
  const products = [...named, ...domains, ...brands(pack.baseline)].filter((name) => name.length > 2);
  const compares = searches.some((search) => SHAPES.comparison.test(search.toLowerCase()) && products.some((product) => names(search, product)));
  const business = [...new Set([...text(pack.business.name), ...brands(pack.business.domain)])].filter((name) => name.length > 2);
  // Every market rival on every page type: a figure beside a name is that owner's own.
  const ownPassages = (domain: string): string => pack.claims.filter((claim) => claim.product === domain).map((claim) => claim.passage).join("\n");
  const rivalOwners = namedRivals(pack.business.rivals ?? [], pack.business.market).map((rival) => ({ names: [...text(rival.name), brandOf(rival.domain)].filter((name) => name.length > 2), holds: ownPassages(rival.domain) }));
  const pageCounts = [...counts.values(), ...listed, pack.questions.length, options ?? 0].filter((count) => count > 1).join(" ");
  // A count leads a title only as the top results' titles do, two of their first five, and only as the page's questions or steps.
  const serp = [...new Set(pack.claims.filter((claim) => claim.kind === "top_result").map((claim) => claim.title))].slice(0, 5);
  const sectionCounts = serp.filter((title) => countedIn(title) !== null).length >= 2 ? [counts.get("question") ?? 0, counts.get("steps") ?? 0, ...listed] : [];
  const evidence = [...evidenceOf(pack), ...pack.target.searches].join("\n");
  const rule: TitleRuleInputs = {
    type: pack.type,
    searches: pack.target.searches,
    terms: [...new Set([...searches, pack.target.question].map(undated))],
    follow: pack.questions,
    asks: (searches.length === 0 ? [pack.target.question] : searches).some((search) => asksQuestion(search, language)),
    // A rival's name is a title's detail only on the page that compares
    // them: anywhere else it is a claim about a rival the title cannot bear out.
    rivals: pack.type === "listicle" ? [...new Set([...named, ...domains])].filter((name) => name.length > 2) : [],
    places: [...text(market.area?.place?.name), ...text(market.area?.place?.region)],
    holds: `${evidence}\n${pageCounts}`,
    year: new Date(pack.builtAt).getUTCFullYear(),
    titles: pack.pages.flatMap((each) => text(each.title)),
    description: page.description,
    ...(pack.locale === undefined ? {} : { language }),
    ...(pack.hot === true ? { hot: true as const } : {}),
    ...(options === undefined ? { counts: sectionCounts.filter((count) => count > 1) } : { options }),
    ...(compares && business.length > 0 ? { business } : {}),
    owners: { rivals: rivalOwners, business: { names: business, holds: [...pack.facts.map((fact) => fact.passage), ...packStatements(pack), ownPassages(pack.business.domain)].join("\n") }, page: pageCounts },
  };
  const title = plannedTitle(pack);
  // The planner checked a kept angle's figures; a title with none was proposed from its search alone.
  const sourced = title !== null && figureUnowned(title, rule) === null && (pack.target.promise !== undefined || figuresHeld(title, evidence, pageCounts, language));
  return pack.refreshed === true || sourced ? { ...rule, planned: true } : rule;
}

/** The title the row was planned with, as This Week shows it. `null` where the row holds none. */
function plannedTitle(pack: Pick<ContextPack, "target">): string | null {
  // A pack stored before `title` was carried holds a kept angle's as its question.
  const { title = pack.target.promise === undefined ? "" : pack.target.question } = pack.target;
  return undated(title.trim()) || null;
}

/** What the page is written for: the row's target, or its search alone where the planned title states a figure no
 *  source holds, so neither that title nor its promise reaches the writer or vouches for the figure. */
export function targetOf(pack: ContextPack): ContextPack["target"] {
  const { searches, question } = pack.target;
  return plannedTitle(pack) === null || titleRuleFor(pack, { description: "" }).planned === true ? pack.target : { question: searches[0] ?? question, searches };
}

/** The page's title and its H1: the planned one, else its search. One still as typed, no capital past its first letter,
 *  takes each name as the pack writes it ("ai" is "AI"). Never empty, 0¢. */
export function titleOf(pack: ContextPack): string {
  const target = targetOf(pack), search = target.question.trim();
  const title = plannedTitle({ target }) ?? (unclaimedSuperlatives(pack)(undated(search)) || search);
  const typed = !/\p{Lu}/u.test(title.slice(1));
  return pageTitle(typed ? ownCased(title, [...pack.facts, ...pack.claims].map((each) => each.passage)) : title, pack.locale?.language);
}

/** The figures a title states that are the business's own promise, offer or price: a promise figure is never a
 *  title's specific on a page that does not sell it (owner OR4, 2026-10-31). Empty on an offering page or a live page an earlier rule refreshed. */
export function promiseFigures(title: string, pack: ContextPack): string[] {
  if (pack.type === "offering" || pack.refreshed === true) return [];
  const knowledge = pack.profile?.knowledge;
  const own = [
    ...(pack.profile?.promises ?? []),
    ...(knowledge?.offerings ?? []).flatMap((offering) => [offering.name, ...offering.features, ...offering.prices]),
    ...(knowledge?.differentiators ?? []).map((item) => item.text),
  ];
  const language = pack.locale?.language ?? "en";
  const figures = (line: string): string[] =>
    figuresIn(withoutSerials(line, language), language).flatMap((figure) => (/^(?:19|20)\d\d$/.test(figure.raw) ? [] : figure.values));
  const promised = new Set(own.flatMap(figures));
  return [...new Set(figures(title))].filter((figure) => promised.has(figure));
}
