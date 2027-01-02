// SPEC §7: the listicle's comparison table, laid out in code from the pack before a word is
// written, so no rival's column is lost to a writer's "not stated".
//   * Rows are the options: the business, then each rival whose own pricing or feature page yielded a claim. Columns
//     are what each option's own page says of its pricing (its pricing page first) and of what it does (a dozen words).
//   * A criterion most options lack leaves, never the price where the business's and one other's are known; an option
//     without one that stays says it is not on the pages read.
//   * The writer names the other criteria a buyer of this thing chooses on (`WrittenCriterion`). A cell of its stands
//     only where the option's own passages back its figures and words, its column where three in four options have it, and a price for one of a thing is worked out here.
//   * A price keeps its own currency and nothing converts; a line says so where the cells hold two.
//     A rival whose page prices on request has "Custom pricing", or its plan and "price on
//     request".
//   * The table is dated: the day the oldest of the pages its price cells cite was read.
//   * What each does is the writer's short fact where its passage backs it. A cell names the tier its claim is true of, and *What it does* prefers a claim true of every plan.
//   * On an alternatives page the subject's row stands under the business's, as the baseline, and is not counted.
//   * Fewer rivals than the template sets is no comparison: `null`, and the page is a Q&A (`./pack.ts`). A page that sets
//     the business against one competitor (`pack.pair`) reads down its criteria.
// Pure: one pack gives one table, so the pack's check, the prompt and the laid-out page read the same table.
import { pagePathAlternation } from "@/lib/locale/language";
import type { CopyKey } from "@/lib/presentation/copy";
import { hostOf } from "@/lib/host";
import { copyIn } from "@/lib/presentation/copy/translated";
import { AMOUNT_RE, BY, EVERY, FROM_BEFORE_RE, MONTH_RE, NOT_NOW_AFTER_RE, NOT_NOW_BEFORE_RE, PER_RE, PRICE_RE, RANGE_BEFORE_RE, RETIRED_RE, YEAR_RE } from "../price";
import { safeHref } from "../links/apply";
import { literalClaimMatch } from "../claims/literal";
import { isPlaceholderCell } from "../rules/cells";
import { topicWords } from "../rules/gaps";
import { namedRivals } from "../rules/rivals";
import { dayIn } from "../rules/when-said";
import { TABLE_ROW_RE, splitSentences } from "../rules/text";
import type { PromptKnowledge } from "../voice/profile-block";
import type { ContextPack } from "./pack";
import { TERMS_RES } from "./claims";
import { completeTables, currenciesOf } from "./sources";
import { sameSite, topicStems, withoutNames } from "./source-tier";
import { claimRate, moneyAs, rateOf, taxNote, type Rate } from "./sums";

type Criterion = "pricing" | "does";
const CRITERIA: readonly Criterion[] = ["pricing", "does"];
const CLAIM_KIND = { pricing: "rival_pricing", does: "rival_features" } as const;
const HEADER = { pricing: "body.table.pricing", does: "body.table.does" } as const;

interface Cell {
  text: string;
  url: string | null;
  /** The plan the cell is true of, where its page names one. */
  plan?: string;
  /** The price a sum may run over, on a price cell. */
  rate?: Rate | null;
  /** What code worked out for it, as written. */
  sum?: string;
}

/** A criterion the writer names from the pack, with what it read for each option. `per`: the one thing the value counts. */
export interface WrittenCriterion {
  name: string;
  per: string | null;
  cells: { option: string; value: string; url: string | null }[];
}

interface Column {
  name: string;
  cells: (Cell | undefined)[];
}

/** One option of the table: the business, a rival or the baseline. */
export interface TableRow {
  domain: string;
  name: string;
  own: boolean;
}

interface Option extends TableRow {
  /** The product an alternatives page is about. */
  baseline?: boolean;
  /** When the page its price cell cites was read. */
  pricedAt?: string;
  cells: Partial<Record<Criterion, Cell>>;
}

export interface ComparisonTable {
  markdown: string;
  /** The line under the table: when its prices were last checked. */
  checked: string | null;
  /** The line beside it where the prices are in more than one currency, else `null`. */
  currencies: string | null;
  /** The options' names, the business first: what the page counts. The
   *  baseline is not one of them. */
  options: string[];
  /** Every row, the baseline's among them, in the table's order. */
  rows: TableRow[];
  /** The name of the product the page lists alternatives to, where its own page gave a claim, with
   * or without its row; else `null`. */
  baseline: string | null;
  /** The sums it states, each with the page of the price it runs over and whose price that is (`null`, the business's). */
  sums: { is: string; url: string | null; product: string | null }[];
}

type TablePack = Pick<ContextPack, "business" | "profile" | "facts" | "claims" | "products" | "builtAt" | "target"> & Pick<Partial<ContextPack>, "locale" | "baseline" | "neverClaim" | "pair" | "ownPrice">;

/** The table's own labels, in the page's language. */
function say(pack: TablePack, key: CopyKey, vars?: Record<string, string | number>): string {
  return copyIn(pack.locale?.language ?? "en", key, vars);
}

/** A pricing claim that says the price is agreed, not published. */
const CUSTOM_RE = /\b(?:custom|tailored|bespoke|on request|quote|contact (?:us|sales)|talk to (?:us|sales))\b/i;
const FROM_RE = /\b(?:starts?|starting|from)\b/i;
const ONE_PLAN_RE = /\benterprise\b/i;
const PRICE_PAGE_RE = new RegExp(`/(?:pricing|prices?|plans?|${pagePathAlternation("pricing")})(?![a-z])[^/]*/?$`, "i");
const isUrl = (text: string): boolean => /^https?:\/\//.test(text);
// A price is printed only where what follows it is understood in full: named units, then the end of the text or of
// a clause, or a word that starts a new statement. Anything else leaves the cell empty, never a shortened price.
// A dot or colon ends a clause only at the end of the text or before a capital, so "1.000", "1.5" and "approx. 5" stay inside it.
const STOP = String.raw`[;!?)]|[.:](?=\s+\p{Lu}|\s*$)`;
const END_RE = new RegExp(String.raw`^\s*(?:$|${STOP}|[,–—]?\s*(?:but|aber|while|während|whereas)\s)`, "u");
/** On a plan's card the next line follows its price with no mark between; one that goes on about paying is no next line. */
const CARD_RE = /^\s+[\p{Lu}$€£¥]/u;
const PAYING_RE = new RegExp(String.raw`^\s+(?:${BY}|${EVERY}|billed|paid|when|if|plus|excl\p{L}*|incl\p{L}*|exc|inc|ex|with|first|intro\p{L}*|then|after|minimum|setup|zzgl|inkl\p{L}*|exkl\p{L}*|bei|dann|danach|mindest\p{L}*|laufzeit|vat|tax|mwst|for (?:the )?(?:first|\d)|für (?:die ersten|\d))(?![\p{L}])`, "iu");
// After a period, a clause on what the price buys, whom it is for or for how long, printed word for word.
const FOR_RE = new RegExp(String.raw`^\s+[Ff](?:or|ür)\s(?:(?!${STOP}).)*`, "u");
const FOR_WORDS = 12;
/** A billing term in the next sentence belongs to the price before it. */
const BILLED_NEXT_RE = new RegExp(String.raw`^\s*[.;:!?)]\s*(?:\p{L}+\s+){0,2}(?:${EVERY})(?![\p{L}])`, "iu");
/** The capitalised word a price follows, the plan's name unless it is a word for prices or the product's own name. */
const PLAN_BEFORE_RE = /(?<![\p{L}])(\p{Lu}[\p{L}+]*)\s*[:–-]?\s*$/u;
const NOT_PLAN_RE = /^(?:pricing|prices?|plans?|from|starting|starts?|only|just|costs?|preise?|ab|nur)$/i;
const DOES_WORDS = 12;

/** A stated price as a cell holds it: the plan, the one amount the passage charges now as its page writes it, and
 *  what qualifies it — "from", how often or per what it is paid. A passage with no single such amount gives none. */
function priceOf(pack: TablePack, passage: string, product: string, plan?: string | null): string | undefined {
  const digits = (at: RegExpMatchArray | undefined): string | undefined => at?.[0].replace(/[^\d.,]/g, "");
  // One figure given in two currencies side by side ("€99 $99 /mo") is one price, the one its period follows.
  const now = [...passage.matchAll(AMOUNT_RE)].filter((at, index, all) => digits(at) !== digits(all[index + 1]) || passage.slice(at.index + at[0].length, all[index + 1]!.index).trim() !== "").filter((at) => !NOT_NOW_BEFORE_RE.test(passage.slice(0, at.index)) && !NOT_NOW_AFTER_RE.test(passage.slice(at.index + at[0].length)));
  if (now.length !== 1) return undefined;
  const at = now[0]!;
  const head = passage.slice(0, at.index), rest = passage.slice(at.index + at[0].length);
  if (RANGE_BEFORE_RE.test(head)) return undefined;
  const per = PER_RE.exec(rest)?.[0] ?? "";
  // A period alone is said in the table's own words.
  const said = (per.match(/\p{L}+/gu) ?? []).filter((word) => !new RegExp(`^(?:${BY})$`, "iu").test(word));
  const period = said.length === 0 ? undefined : said.every((word) => MONTH_RE.test(word)) ? "body.table.monthly" : said.every((word) => YEAR_RE.test(word)) ? "body.table.yearly" : undefined;
  const after = rest.slice(per.length);
  const card = period !== undefined && CARD_RE.test(after) && !PAYING_RE.test(after);
  const run = period === undefined || card ? "" : (FOR_RE.exec(after)?.[0] ?? "");
  const clause = run.replace(/\s+/g, " ").trim();
  if (clause.split(" ").length > FOR_WORDS) return undefined;
  const tail = after.slice(run.length);
  if ((!card && !END_RE.test(tail)) || BILLED_NEXT_RE.test(tail)) return undefined;
  const amount = at[0].replace(/\s+/g, " ").replace(/^([$€£¥]) /, "$1").replace(/[.,]$/, "");
  const unit = per.trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");
  const priced = period !== undefined ? say(pack, period, { price: amount }) : unit === "" || unit.startsWith("/") ? `${amount}${unit}` : `${amount} ${unit}`;
  const paid = clause === "" ? priced : `${priced} ${clause[0]!.toLowerCase()}${clause.slice(1)}`;
  const value = FROM_BEFORE_RE.test(head) ? say(pack, "body.table.from", { price: paid }) : paid;
  const before = PLAN_BEFORE_RE.exec(head)?.[1];
  const named = plan?.trim() || (before === undefined || NOT_PLAN_RE.test(before) || product.toLowerCase().includes(before.toLowerCase()) ? undefined : before);
  return named ? `${named}, ${value}` : value;
}

/** What a product does: the passage's first sentence, a long one only to where a clause of it ends, never cut mid-phrase. */
function shortOf(passage: string | undefined): string | undefined {
  const first = splitSentences((passage ?? "").replace(/\s+/g, " ").trim())[0]?.trim() ?? "";
  if (first.split(" ").length <= DOES_WORDS) return first;
  const clause = /^.*?(?=\s*[;:–—(]|\s-\s)/u.exec(first)?.[0] ?? "";
  return clause.split(" ").length >= DOES_WORDS / 2 ? clause : first;
}

/** A value a table can hold: said in words, and not words that say a value
 *  is missing. */
function cell(text: string | undefined, url: string | null, plan?: string | null): Cell | undefined {
  const words = (text ?? "").replace(/\s+/g, " ").trim();
  if (words === "" || isPlaceholderCell(words)) return undefined;
  const named = (plan ?? "").replace(/\s+/g, " ").trim();
  return named === "" ? { text: words, url } : { text: words, url, plan: named };
}

const withRate = (held: Cell | undefined, rate: Rate | null): Cell | undefined => (held === undefined ? undefined : { ...held, rate });

/** A price an offering lists: an amount, or the one word that says it costs nothing. */
const isPrice = (text: string): boolean => PRICE_RE.test(text) || /^\s*(?:free|kostenlos|gratis)\s*$/i.test(text);

/** How a price is charged: its currency, and what it is paid per. */
const like = (of: Rate): string => [of.written.replace(/[\d.,\s]/g, ""), ...of.units.map((unit) => (MONTH_RE.test(unit) ? "month" : YEAR_RE.test(unit) ? "year" : unit.toLowerCase()))].join("/");

/** The lowest of an option's published prices that are charged like the first of them: one currency, per the same units. */
function lowestOf<T>(priced: readonly T[], rate: (each: T) => Rate | null): T | undefined {
  const first = priced[0], base = first === undefined ? null : rate(first);
  return base === null ? first : priced.reduce((least, each) => { const now = rate(each); return now !== null && like(now) === like(base) && now.value < rate(least)!.value ? each : least; }, first!);
}

type Offerings = PromptKnowledge["offerings"];

/** Of the offerings with a price, the one the page's topic is about, else the one named after the business. */
function offeringFor(pack: Pick<TablePack, "business" | "target" | "products" | "pair">, listed: Offerings): Offerings[number] | undefined {
  // The one competitor's name may hold a word of an offering's ("Website Grader"), and says nothing of which offering is meant.
  const rival = [...namedRivals(pack.business.rivals, pack.business.market), ...pack.products].filter((product) => product.domain === pack.pair);
  const topic = topicWords([pack.target.question, ...pack.target.searches].map((text) => withoutNames(text, rival)).join(" "));
  const shared = (offering: Offerings[number]): number => [...topicWords(offering.name)].filter((word) => topic.has(word)).length;
  // On a page that lists products like the business's, the business's own product is the offering named after it.
  const own = new Set([pack.business.name ?? "", (pack.business.domain || "").split(".")[0] ?? ""].map((name) => name.trim().toLowerCase()).filter(Boolean));
  return listed.filter((offering) => shared(offering) > 0).sort((left, right) => shared(right) - shared(left))[0] ?? listed.find((offering) => own.has(offering.name.trim().toLowerCase()));
}

/** The price the business sets beside one competitor's: that of `offeringFor`, else the one its offerings state on the most
 *  of its pages. `null` where two are stated on as many, or where it is charged by the month for something else. A free
 *  offer stands only as `offeringFor` and where nothing has a price. */
export function ownPriceOf(pack: Parameters<typeof offeringFor>[0], offerings: Offerings): Exclude<ContextPack["ownPrice"], undefined> {
  const byMonth = (text: string): boolean => monthly({ text, url: null, rate: rateOf(text) }) !== null;
  const paid = offerings.some((offering) => offering.prices.some((text) => PRICE_RE.test(text)));
  const stated = offerings.flatMap((offering) => {
    const prices = offering.prices.filter((text) => (paid ? PRICE_RE.test(text) : isPrice(text))), months = prices.filter(byMonth);
    const text = lowestOf(months.length > 0 ? months : prices, rateOf);
    return text === undefined ? [] : [{ offering, text }];
  });
  const about = offeringFor(pack, stated.map((each) => each.offering)), chosen = stated.find((each) => each.offering === about);
  const priceOn = ({ offering, text }: (typeof stated)[number], name?: string) => ({ text, url: isUrl(offering.from) ? offering.from : null, ...(name === undefined ? {} : { name }) });
  if (chosen !== undefined) return priceOn(chosen);
  if (!paid) return null;
  const alike = new Map<string, typeof stated>();
  for (const each of stated) {
    const rate = rateOf(each.text), key = rate === null ? each.text.toLowerCase() : `${like(rate)} ${rate.value}`;
    alike.set(key, [...(alike.get(key) ?? []), each]);
  }
  const pages = (group: typeof stated): number => new Set(group.map((each) => each.offering.from)).size;
  const [most, next] = [...alike.values()].sort((left, right) => pages(right) - pages(left));
  if (most === undefined || (next !== undefined && pages(next) === pages(most)) || (!byMonth(most[0]!.text) && stated.some((each) => byMonth(each.text)))) return null;
  // One offering's price is that offering's, and says so; a price several state is the business's.
  return priceOn(most.find((each) => PRICE_PAGE_RE.test(each.offering.from)) ?? most[0]!, most.length === 1 ? most[0]!.offering.name : undefined);
}

/** The business's own row: beside one competitor the price its pack chose, else its offering's for the page, else no price. */
function ownOption(pack: TablePack): Option {
  const offerings = pack.profile?.knowledge?.offerings ?? [];
  const priced = offeringFor(pack, offerings.filter((offering) => offering.prices.some(isPrice)));
  const price = lowestOf((priced?.prices ?? []).filter(isPrice), rateOf);
  const own = pack.ownPrice === undefined ? { text: price, url: priced !== undefined && isUrl(priced.from) ? priced.from : null, name: undefined } : pack.ownPrice;
  const described = priced !== undefined && priced.features.length > 0 ? priced : offerings.find((offering) => offering.features.length > 0);
  return {
    domain: pack.business.domain,
    name: pack.business.name ?? pack.business.domain,
    own: true,
    cells: {
      pricing: withRate(cell(own?.text, own?.url ?? null, own?.name), rateOf(own?.text ?? "")),
      does:
        cell(shortOf(described?.features[0]), described !== undefined && isUrl(described.from) ? described.from : null) ??
        cell(shortOf(pack.profile?.products[0] ?? pack.profile?.job ?? undefined), null),
    },
  };
}

/** How the site's market names a rival, else how the top results that named it do, else its domain. */
export function rivalName(pack: Pick<ContextPack, "business" | "products">, domain: string): string {
  const rivals = (pack.business.market as { rivals?: unknown } | null)?.rivals;
  const named = Array.isArray(rivals)
    ? (rivals as { name?: unknown; domain?: unknown }[]).find((rival) => rival?.domain === domain && typeof rival.name === "string")
    : undefined;
  if (typeof named?.name === "string" && named.name.trim() !== "") return named.name.trim();
  return pack.products.find((product) => product.domain === domain)?.name?.trim() || domain;
}

/** What a rival's own site says of itself, a page of it among the top results included. */
const ownClaims = (pack: TablePack, domain: string) => pack.claims.filter((claim) => claim.product === domain || (claim.about === domain && sameSite(hostOf(claim.url), domain)));

function rivalOption(pack: TablePack, domain: string): Option {
  const claims = ownClaims(pack, domain);
  const pricing = claims.filter((claim) => claim.kind === CLAIM_KIND.pricing);
  // A figure as its page states it; else, where the page says the price is agreed with the vendor,
  // that — never a pricing-page line that states neither ("Trusted by 3000+ brands"). Of several
  // figures the lowest it charges, its pricing page's over any other's. With none, a line
  // about one plan ("Enterprise: custom") names the plan that is priced on request.
  const current = pricing.filter((claim) => PRICE_RE.test(claim.passage) && !RETIRED_RE.test(claim.passage));
  const listed = current.filter((claim) => PRICE_PAGE_RE.test(claim.url));
  const figures = listed.length > 0 ? listed : current;
  const priced = lowestOf([...figures.filter((claim) => FROM_RE.test(claim.passage)), ...figures].filter((claim) => priceOf(pack, claim.passage, rivalName(pack, domain), claim.plan) !== undefined), claimRate);
  const custom = priced === undefined ? (pricing.find((claim) => CUSTOM_RE.test(claim.passage) && !ONE_PLAN_RE.test(claim.passage)) ?? pricing.find((claim) => ONE_PLAN_RE.test(claim.passage))) : undefined;
  const onRequest = custom === undefined ? undefined : (custom.plan ?? ONE_PLAN_RE.exec(custom.passage)?.[0]);
  // What it does: said of the product by name, on a page that is not its
  // price list, where the pack holds such a claim.
  const name = rivalName(pack, domain).toLowerCase();
  // A trial or a refund is a term of the sale, and says what the product does only where nothing else is known.
  const stated = claims.filter((claim) => claim.kind === CLAIM_KIND.does), sold = stated.filter((claim) => !TERMS_RES.some((term) => term.test(claim.passage)));
  const features = sold.length > 0 ? sold : stated;
  const described = features.filter((claim) => !PRICE_PAGE_RE.test(claim.url));
  // A claim true of every plan before one plan's.
  const whole = (each: readonly typeof claims[number][]) => each.filter((claim) => (claim.plan ?? null) === null);
  const does =
    whole(described).find((claim) => claim.passage.toLowerCase().includes(name)) ??
    whole(described)[0] ??
    whole(features)[0] ??
    described.find((claim) => claim.passage.toLowerCase().includes(name)) ??
    described[0] ??
    features[0];
  return {
    domain,
    name: rivalName(pack, domain),
    own: false,
    ...((priced ?? custom) === undefined ? {} : { pricedAt: (priced ?? custom)!.readAt }),
    cells: {
      pricing:
        priced !== undefined
          ? withRate(cell(priceOf(pack, priced.passage, rivalName(pack, domain), priced.plan), priced.url, priced.plan), claimRate(priced))
          : custom !== undefined
            ? cell(onRequest ? say(pack, "body.table.customPlan", { plan: onRequest[0]!.toUpperCase() + onRequest.slice(1) }) : say(pack, "body.table.custom"), custom.url)
            : undefined,
      does: cell(shortOf(does?.passage), does?.url ?? null, does?.plan),
    },
  };
}

/** A cell's words as one table cell: on one line, with no bar or bracket a
 *  parser would read as structure, linked to the page they were read from. */
function written(held: Cell): string {
  const text = held.text.replace(/[[\]]/g, "").replace(/\|/g, "/");
  const linked = held.url === null ? text : `[${text}](${safeHref(held.url)})`;
  // The tier the cell shows, in its page's own words, where the claim does not already say it.
  const plan = held.plan?.replace(/[[\]|]/g, "");
  return plan === undefined || text.toLowerCase().includes(plan.toLowerCase()) ? linked : `${plan}: ${linked}`;
}

const CELL_WORDS = 12;
const keyOf = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
const DENIES_RE = /(?<![\p{L}])(?:no|non|not|never|none|without|kein\w*|nicht|nie|ohne)(?![\p{L}])/iu;
const figuresIn = (text: string): string[] => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((figure) => figure.replace(/[.,]/g, ""));

/** Whether a passage bears a cell out: each figure of it, two thirds of its words (half beside a figure), and a denial only where the passage denies. */
function backs(pack: TablePack, value: string, passage: string): boolean {
  const language = pack.locale?.language ?? "en", held = new Set(figuresIn(passage)), figures = figuresIn(value), words = [...topicStems(value, language)].filter((word) => !/^\d+$/.test(word)), said = topicStems(passage, language);
  if (figures.some((figure) => !held.has(figure)) || (DENIES_RE.test(value) && !DENIES_RE.test(passage))) return false;
  return words.length === 0 ? figures.length > 0 : words.filter((word) => said.has(word)).length * 3 >= words.length * 2 || (figures.length > 0 && (words.filter((word) => said.has(word)).length + figures.length) * 2 >= words.length + figures.length);
}

/** What the business says of itself, each passage with the page it was read on. */
function ownPassages(pack: TablePack): { passage: string; url: string | null; plan?: undefined }[] {
  const knowledge = pack.profile?.knowledge;
  return [
    ...pack.facts,
    ...(knowledge?.offerings ?? []).flatMap((offering) => [...offering.features, ...offering.prices, ...offering.uses].map((passage) => ({ passage, url: isUrl(offering.from) ? offering.from : null }))),
    ...[...(knowledge?.audience ?? []), ...(knowledge?.differentiators ?? []), ...(knowledge?.hours ?? []), ...(knowledge?.integrations ?? [])].map(({ text }) => ({ passage: text, url: null })),
    ...(pack.profile?.promises ?? []).map((passage) => ({ passage, url: null })),
  ];
}

/** A written criterion's value for each option, where the option's own passages bear it out, linked to the page they are on. */
function valuesOf(pack: TablePack, criterion: WrittenCriterion, options: readonly Option[]): (Cell | undefined)[] {
  return options.map((option) => {
    const said = criterion.cells.find((each) => keyOf(each.option) === keyOf(option.name));
    if (said === undefined || said.value.trim().split(/\s+/).length > CELL_WORDS) return undefined;
    const held = option.own ? ownPassages(pack) : ownClaims(pack, option.domain).filter((claim) => claim.url === said.url);
    const backing = [...held.filter((each) => each.url === said.url), ...held].find((each) => backs(pack, said.value, each.passage));
    const made = backing === undefined ? undefined : cell(said.value, backing.url, backing.plan);
    return made === undefined || literalClaimMatch(written(made), pack.neverClaim ?? []) !== null ? undefined : made;
  });
}

/** A written criterion as the table's columns: the values the pack bears out, then what one of the thing they count costs a
 *  month. Neither stands without the business's own value, nor where most options have none. */
function columnsOf(pack: TablePack, criterion: WrittenCriterion, options: readonly Option[]): Column[] {
  const stands = (column: Column): boolean => column.cells[0] !== undefined && column.cells.filter((held) => held === undefined).length * 4 <= column.cells.length;
  const name = criterion.name.replace(/\s+/g, " ").trim();
  const cells = valuesOf(pack, criterion, options);
  const column = { name, cells };
  if (name === "" || CRITERIA.some((each) => keyOf(say(pack, HEADER[each])) === keyOf(name)) || !stands(column)) return [];
  if (criterion.per === null || !/^\p{L}[\p{L} -]{1,30}$/u.test(criterion.per)) return [column];
  const each = options.map((option, at): Cell | undefined => {
    const price = monthly(option.cells.pricing), counted = cells[at], count = counted?.text.match(/\d+(?:[.,]\d+)*/g) ?? [], times = /^\d+$|^\d{1,3}(?:[.,]\d{3})+$/.test(count[0] ?? "") ? Number(count[0]!.replace(/[.,]/g, "")) : 0;
    // Both are of one plan, or the sum is of neither.
    if (price === null || counted === undefined || count.length !== 1 || times === 0 || (option.own ? false : (counted.plan ?? null) !== price.plan)) return undefined;
    const sum = moneyAs(price, price.value / times, pack.locale?.language ?? "en");
    return { text: `${sum} (${price.written} ÷ ${count[0]})`, url: price.url, sum };
  });
  const sums = { name: say(pack, "body.table.per", { unit: criterion.per.trim() }), cells: each };
  return stands(sums) ? [column, sums] : [column];
}

/** The one amount a price cell charges each month, or `null` where it states another period, a lowest price or none. */
function monthly(held: Cell | undefined): { value: number; written: string; url: string | null; plan: string | null } | null {
  const rate = held?.rate ?? null;
  // A card may say its month twice ("$95 /mo Monthly").
  if (rate === null || rate.units.length === 0 || !rate.units.every((unit) => MONTH_RE.test(unit)) || FROM_BEFORE_RE.test(rate.text.slice(0, rate.text.indexOf(rate.written)))) return null;
  return { value: rate.value, written: rate.written, url: held!.url, plan: held!.plan ?? null };
}

/** What twelve months cost beside each other, where every option is paid by the month. */
function yearOf(pack: TablePack, options: readonly Option[]): Column[] {
  const prices = options.map((option) => monthly(option.cells.pricing));
  if (prices.some((price) => price === null)) return [];
  // What each side's page says of tax on this price, or on all its prices, where the two do not say the same.
  const taxes = options.map((option, at) => {
    const said = option.own ? ownPassages(pack) : ownClaims(pack, option.domain).filter((claim) => claim.kind === CLAIM_KIND.pricing), price = prices[at]!, amounts = (text: string): string[] => figuresIn((text.match(AMOUNT_RE) ?? []).join(" "));
    return taxNote([option.cells.pricing!.text, ...said.filter((each) => (PRICE_RE.test(each.passage) ? amounts(each.passage).includes(amounts(price.written)[0]!) : !option.own || each.url === price.url)).map((each) => each.passage)]);
  });
  const uneven = new Set(taxes).size > 1;
  return [{ name: say(pack, "body.table.year"), cells: prices.map((price, at) => {
    const sum = moneyAs(price!, price!.value * 12, pack.locale?.language ?? "en");
    return { text: `${sum} (${price!.written} × 12)${uneven && taxes[at] !== undefined ? `, ${taxes[at]}` : ""}`, url: price!.url, sum };
  }) }];
}

/**
 * The comparison table a listicle's pack gives, or `null` where it holds no
 * comparison: no fact for the business's own row, or fewer than `minRivals`
 * rivals with one. `asked` adds columns and never an option.
 */
export function comparisonTable(pack: TablePack, minRivals: number, asked: readonly WrittenCriterion[] = []): ComparisonTable | null {
  // The baseline stands under the business, and is no option.
  const baseline = pack.products.find((product) => product.domain === pack.baseline);
  let options = [
    ownOption(pack),
    ...(baseline === undefined ? [] : [{ ...rivalOption(pack, baseline.domain), baseline: true }]),
    ...pack.products.filter((product) => product !== baseline).map((product) => rivalOption(pack, product.domain)),
  ];
  // A cell in the customer's never-claim words is left empty: no repair or rewrite reaches a table laid in code.
  for (const { cells } of options) {
    for (const criterion of CRITERIA) if (cells[criterion] !== undefined && literalClaimMatch(written(cells[criterion]), pack.neverClaim ?? []) !== null) delete cells[criterion];
  }
  let criteria = [...CRITERIA];
  // A criterion most options lack goes; then an option left with nothing to
  // say goes; until neither changes.
  for (;;) {
    // The price stays wherever the business's own and one other's are known: a buyer asks it first.
    const kept = criteria.filter((criterion) => options.filter((option) => option.cells[criterion] === undefined).length * 2 <= options.length || (criterion === "pricing" && options[0]?.cells.pricing !== undefined && options.filter((option) => option.cells.pricing !== undefined).length > 1));
    const filled = options.filter((option) => kept.some((criterion) => option.cells[criterion] !== undefined));
    if (kept.length === criteria.length && filled.length === options.length) break;
    criteria = kept;
    options = filled;
  }
  const counted = options.filter((option) => option.baseline !== true);
  if (criteria.length === 0 || options[0]?.own !== true || counted.length - 1 < minRivals) return null;

  const added = asked.flatMap((criterion) => columnsOf(pack, criterion, options));
  // What each does is the writer's short fact where a passage backs it, else its page's own sentence.
  const fact = asked.find((criterion) => keyOf(criterion.name) === keyOf(say(pack, HEADER.does)));
  if (fact !== undefined) valuesOf(pack, fact, options).forEach((held, at) => { if (held !== undefined) options[at]!.cells.does = held; });
  // It gives way where the price stands with two criteria of the buyer's own, or it is told of too few, or a side is still a long sentence and two others stand.
  const long = options.some((option) => (option.cells.does?.text.split(" ").length ?? 0) > CELL_WORDS) && added.length + (criteria.includes("pricing") ? 1 : 0) >= 2;
  const told = options.filter((option) => option.cells.does !== undefined).length * 4 >= options.length * 3;
  const shown = long || (criteria.includes("pricing") && (added.length >= 2 || !told)) ? criteria.filter((criterion) => criterion !== "does" || options.some((option, at) => option.cells.pricing === undefined && added.every((column) => column.cells[at] === undefined))) : criteria;
  const base = shown.flatMap((criterion): Column[] => [
    { name: say(pack, HEADER[criterion]), cells: options.map((option) => option.cells[criterion]) },
    ...(criterion === "pricing" && pack.pair !== undefined ? yearOf(pack, options) : []),
  ]);
  const columns = [...base.filter((column) => column.name !== say(pack, HEADER.does)), ...added, ...base.filter((column) => column.name === say(pack, HEADER.does))];
  const row = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
  const named = options.map((option) => (option.baseline === true ? say(pack, "body.table.baseline", { name: option.name }) : option.name).replace(/\|/g, "/"));
  const filled = columns.map((column) => options.map((option, at) => (column.cells[at] === undefined ? say(pack, option.own ? "body.table.ask" : "body.table.unread") : written(column.cells[at]))));
  const headers = columns.map((column) => column.name.replace(/\|/g, "/"));
  // Two options stand side by side, a criterion a row; more stand one a row.
  const lines = pack.pair === undefined
    ? [[say(pack, "body.table.option"), ...headers], ...options.map((_, at) => [named[at]!, ...filled.map((cells) => cells[at]!)])]
    : [[say(pack, "body.table.criterion"), ...named], ...headers.map((header, at) => [header, ...filled[at]!])];
  const markdown = [row(lines[0]!), row(lines[0]!.map(() => "---")), ...lines.slice(1).map(row)].join("\n");
  // What the page pass would take a row or a column out of is not a table
  // this page can stand on.
  if (completeTables(markdown) !== markdown) return null;
  // ISO dates sort as text. Prices are checked when the pages the price cells cite were read; a table without prices says no such day.
  const priced = criteria.includes("pricing") ? options.flatMap((option) => (option.cells.pricing === undefined || option.pricedAt === undefined ? [] : [option.pricedAt])) : [];
  const oldest = priced.sort()[0] ?? pack.builtAt;
  // Nothing here converts, so a table of more than one currency says so.
  const currencies = new Set(criteria.includes("pricing") ? options.flatMap((option) => [...currenciesOf(option.cells.pricing?.text ?? "")]) : []);
  return {
    markdown,
    checked: criteria.includes("pricing") ? say(pack, "body.table.checked", { date: dayIn(pack.locale?.language ?? "en", new Date(oldest)) }) : null,
    currencies: currencies.size > 1 ? say(pack, "body.table.currencies") : null,
    options: counted.map((option) => option.name),
    rows: options.map(({ domain, name, own }) => ({ domain, name, own })),
    baseline: baseline === undefined ? null : rivalName(pack, baseline.domain),
    sums: columns.flatMap((column) => column.cells.flatMap((held, at) => (held?.sum === undefined ? [] : [{ is: held.sum, url: held.url, product: options[at]!.own ? null : options[at]!.domain }]))),
  };
}

/** A written comparison with one competitor, with the business's own price in its table, and the row that holds it; `null`
 *  where it states one of `prices`, the business's own, or has no such table. */
export function withOwnPrice(pack: TablePack, markdown: string, prices: readonly string[]): { markdown: string; row: string } | null {
  const table = pack.pair === undefined || pack.ownPrice == null ? null : comparisonTable(pack, 1);
  if (table === null) return null;
  const built = table.markdown.split("\n"), lines = markdown.split("\n"), label = `| ${say(pack, HEADER.pricing)} |`, empty = `${label} ${say(pack, "body.table.ask")} |`;
  const row = built.find((line) => line.startsWith(label)), head = lines.indexOf(built[0]!);
  if (row === undefined || row.startsWith(empty) || head === -1) return null;
  let end = head;
  while (TABLE_ROW_RE.test(lines[end] ?? "")) end++;
  const held = lines.findIndex((line, at) => at > head && at < end && line.startsWith(label));
  if (held !== -1) {
    if (!lines[held]!.startsWith(empty)) return null;
    // The competitor's cell stays as it is live: a correction may have moved its price on from the stored pack's.
    const kept = row.slice(0, row.indexOf(" |", label.length + 1) + 2) + lines[held]!.slice(empty.length);
    return { markdown: lines.map((line, at) => (at === held ? kept : line)).join("\n"), row: kept };
  }
  const amounts = (text: string): string[] => (text.match(AMOUNT_RE) ?? []).map((amount) => amount.replace(/\s/g, "")), ours = new Set(prices.flatMap(amounts));
  if (amounts(markdown).some((amount) => ours.has(amount))) return null;
  return { markdown: [...lines.slice(0, head + 2), row, ...lines.slice(head + 2, end), ...(table.checked === null ? [] : ["", table.checked]), ...lines.slice(end)].join("\n"), row };
}

/** The pack with a table's sums on it, so a later check of the page reads each one as worked out from its price's page. */
export function withTableSums(pack: ContextPack, table: ComparisonTable | null): ContextPack {
  const sums = table?.sums ?? [], own = sums.filter((sum) => sum.product === null).map((sum) => sum.is);
  if (sums.length === 0) return pack;
  const claims = pack.claims.map((claim) => {
    const made = sums.filter((sum) => sum.product !== null && sum.product === claim.product && sum.url === claim.url && claim.kind === CLAIM_KIND.pricing).map((sum) => sum.is);
    return made.length === 0 ? claim : { ...claim, sums: [...new Set([...(claim.sums ?? []), ...made])] };
  });
  return { ...pack, claims, ...(own.length === 0 ? {} : { worked: [...new Set([...(pack.worked ?? []), ...own])] }) };
}


/**
 * The body with the built table in the section under `heading`, after that section's opening
 * paragraph — and without any table the writer put there. `table` is the table and whatever stands
 * under it: its dated line and, where it has one, its currencies line. `last` closes the section, after the
 * writer's own words on the table. A body with no such section
 * is returned as it is, and the blocks check stops it.
 */
export function withTable(markdown: string, heading: string | undefined, table: string, last?: string): string {
  const lines = markdown.split("\n");
  const at = heading === undefined ? -1 : lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (at === -1) return markdown;
  const next = lines.findIndex((line, index) => index > at && /^##[ \t]+/.test(line));
  const end = next === -1 ? lines.length : next;
  const section = lines.slice(at + 1, end).filter((line) => !TABLE_ROW_RE.test(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const [opening, ...rest] = section.split(/\n{2,}/);
  const body = [opening ?? "", table, ...rest, last ?? ""].filter((block) => block.trim() !== "").join("\n\n");
  return [...lines.slice(0, at + 1), "", body, "", ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}
