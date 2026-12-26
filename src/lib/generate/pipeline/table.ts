// SPEC §7: the listicle's comparison table, laid out in code from the pack before a word is
// written, so no rival's column is lost to a writer's "not stated".
//   * Rows are the options: the business, then each rival whose own pricing or feature page yielded a claim. Columns
//     are what each option's own page says of its pricing (its pricing page first) and of what it does (a dozen words).
//   * A criterion most options lack leaves; one only a few lack stays, laid out one cell an option naming what it
//     states, so no cell is empty or "not stated".
//   * A price keeps its own currency and nothing converts; a line says so where the cells hold two.
//     A rival whose page prices on request has "Custom pricing", or its plan and "price on
//     request".
//   * The table is dated: the day the oldest of the pages its price cells cite was read.
//   * A cell names the tier its claim is true of, and *What it does* prefers a claim true of every plan.
//   * On an alternatives page the subject's row stands under the business's, as the baseline, and is not counted.
//   * Fewer than two rivals is no comparison: `null`, and the page is a Q&A (`./pack.ts`).
// Pure: one pack gives one table, so the pack's check, the prompt and the laid-out page read the same table.
import { pagePathAlternation } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import type { CopyKey } from "@/lib/presentation/copy";
import { copyIn } from "@/lib/presentation/copy/translated";
import { PRICE_RE } from "../price";
import { literalClaimMatch } from "../claims/literal";
import { isPlaceholderCell } from "../rules/cells";
import { topicWords } from "../rules/gaps";
import { splitSentences } from "../rules/text";
import type { ContextPack } from "./pack";
import { completeTables, currenciesOf } from "./sources";

type Criterion = "pricing" | "does";
const CRITERIA: readonly Criterion[] = ["pricing", "does"];
const CLAIM_KIND = { pricing: "rival_pricing", does: "rival_features" } as const;
const HEADER = { pricing: "body.table.pricing", does: "body.table.does" } as const;

interface Cell {
  text: string;
  url: string | null;
  /** The plan the cell is true of, where its page names one. */
  plan?: string;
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
  /** When this option's pages were read; the business's own row has none. */
  readAt: string[];
  /** When the page its price cell cites was read. */
  pricedAt?: string;
  cells: Partial<Record<Criterion, Cell>>;
}

export interface ComparisonTable {
  markdown: string;
  /** The line under the table: when its prices were last checked. */
  checked: string;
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
}

type TablePack = Pick<ContextPack, "business" | "profile" | "facts" | "claims" | "products" | "builtAt" | "target"> & Pick<Partial<ContextPack>, "locale" | "baseline" | "neverClaim">;

/** The table's own labels, in the page's language. */
function say(pack: TablePack, key: CopyKey, vars?: Record<string, string | number>): string {
  return copyIn(pack.locale?.language ?? "en", key, vars);
}

/** A day, as the page's language writes it. */
export function dayIn(language: Language, at: Date): string {
  return language === "de"
    ? new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(at)
    : DAY.format(at);
}

/** A pricing claim that says the price is agreed, not published. */
const CUSTOM_RE = /\b(?:custom|tailored|bespoke|on request|quote|contact (?:us|sales)|talk to (?:us|sales))\b/i;
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const FROM_RE = /\b(?:starts?|starting|from)\b/i;
const ONE_PLAN_RE = /\benterprise\b/i;
const PRICE_PAGE_RE = new RegExp(`/(?:pricing|prices?|plans?|${pagePathAlternation("pricing")})(?![a-z])[^/]*/?$`, "i");
const isUrl = (text: string): boolean => /^https?:\/\//.test(text);
/** A price a page says is gone is not one the product charges. */
const RETIRED_RE = /\b(?:retired|discontinued|no longer|sunset|withdrawn|eingestellt|nicht mehr)\b/i;
const AMOUNT_RE = /[$€£¥]\s?\d[\d,.]*\d|[$€£¥]\s?\d|\d[\d,.]*\s?(?:[$€£¥]|(?:usd|euros?|eur|gbp)(?![\p{L}]))/giu;
/** An amount after another number and a joining word is the far end of a range, and no single price. */
const RANGE_BEFORE_RE = /\d\s*[$€£¥]?\s*(?:[-–]|to|bis|and|und)\s*$/iu;
/** Words that mark an amount as not what is paid now: a former price, a saving, or a limit or an estimate. */
const NOT_NOW_BEFORE_RE = /(?<![\p{L}])(?:(?:was|were|previously|originally|normally|save|saving|statt|vorher|früher|ursprünglich|spare|sparen)(?:\s+(?:up to|bis zu))?|up to|bis zu|at most|höchstens|max(?:imum|imal)?|under|unter|less than|weniger als|over|über|more than|mehr als|around|about|approx(?:imately)?|ca\.?|circa|etwa|rund)\s*$/iu;
const NOT_NOW_AFTER_RE = /^\s*(?:off|discount|less|rabatt|günstiger|weniger)(?![\p{L}])/iu;
const FROM_BEFORE_RE = /(?<![\p{L}])(?:(?:starts?|starting)\s+(?:at|from)|from|ab)(?:\s+(?:just|only|as little as|nur|schon))?\s*$/iu;
// A price is printed only where what follows it is understood in full: named units, then the end of the text or of
// a clause, or a word that starts a new statement. Anything else leaves the cell empty, never a shortened price.
const UNIT = "hour|hr|day|night|week|month|mon|mo|year|yr|user|seat|person|visit|site|page|bag|item|lesson|call-?out|kg|loaf|stunde|std|tag|nacht|woche|monat|jahr|nutzer|platz|besuch|seite|stück|behandlung";
const BY = "per|pro|je|im|an?|und", EVERY = "monthly|yearly|annually|monatlich|jährlich";
const PER_RE = new RegExp(String.raw`^(?:(?:\s*\/\s*|\s*,?\s+(?:${BY})\s+)(?:${UNIT})(?![\p{L}])|\s+(?:${EVERY})(?![\p{L}]))*`, "iu");
// A dot or colon ends a clause only at the end of the text or before a capital, so "1.000", "1.5" and "approx. 5" stay inside it.
const STOP = String.raw`[;!?)]|[.:](?=\s+\p{Lu}|\s*$)`;
const END_RE = new RegExp(String.raw`^\s*(?:$|${STOP}|[,–—]?\s*(?:but|aber|while|während|whereas)\s)`, "u");
const MONTH_RE = /^(?:mo|mon|month|monthly|monat|monatlich)$/i, YEAR_RE = /^(?:yr|year|yearly|annually|jahr|jährlich)$/i;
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
  const now = [...passage.matchAll(AMOUNT_RE)].filter((at) => !NOT_NOW_BEFORE_RE.test(passage.slice(0, at.index)) && !NOT_NOW_AFTER_RE.test(passage.slice(at.index + at[0].length)));
  if (now.length !== 1) return undefined;
  const at = now[0]!;
  const head = passage.slice(0, at.index), rest = passage.slice(at.index + at[0].length);
  if (RANGE_BEFORE_RE.test(head)) return undefined;
  const per = PER_RE.exec(rest)?.[0] ?? "";
  // A period alone is said in the table's own words.
  const said = (per.match(/\p{L}+/gu) ?? []).filter((word) => !new RegExp(`^(?:${BY})$`, "iu").test(word));
  const period = said.length === 0 ? undefined : said.every((word) => MONTH_RE.test(word)) ? "body.table.monthly" : said.every((word) => YEAR_RE.test(word)) ? "body.table.yearly" : undefined;
  const after = rest.slice(per.length);
  const run = period === undefined ? "" : (FOR_RE.exec(after)?.[0] ?? "");
  const clause = run.replace(/\s+/g, " ").trim();
  if (clause.split(" ").length > FOR_WORDS) return undefined;
  const tail = after.slice(run.length);
  if (!END_RE.test(tail) || BILLED_NEXT_RE.test(tail)) return undefined;
  const amount = at[0].replace(/\s+/g, " ").replace(/[.,]$/, "");
  const unit = per.trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");
  const priced = period !== undefined ? say(pack, period, { price: amount }) : unit === "" || unit.startsWith("/") ? `${amount}${unit}` : `${amount} ${unit}`;
  const paid = clause === "" ? priced : `${priced} ${clause[0]!.toLowerCase()}${clause.slice(1)}`;
  const value = FROM_BEFORE_RE.test(head) ? say(pack, "body.table.from", { price: paid }) : paid;
  const before = PLAN_BEFORE_RE.exec(head)?.[1];
  const named = plan?.trim() || (before === undefined || NOT_PLAN_RE.test(before) || product.toLowerCase().includes(before.toLowerCase()) ? undefined : before);
  return named ? `${named}, ${value}` : value;
}

/** What a product does, in the passage's first sentence cut to its words at a clause where it can be: never a list. */
function shortOf(passage: string | undefined): string | undefined {
  const first = splitSentences((passage ?? "").replace(/\s+/g, " ").trim())[0]?.trim() ?? "";
  const words = first.split(" ");
  if (words.length <= DOES_WORDS) return first;
  const head = words.slice(0, DOES_WORDS).join(" ");
  const clause = head.replace(/\s*[,;:–—(][^,;:–—(]*$/, "");
  return `${clause.split(" ").length >= DOES_WORDS / 2 ? clause : head.replace(/[,;:–—\s]+$/, "")}…`;
}

/** A value a table can hold: said in words, and not words that say a value
 *  is missing. */
function cell(text: string | undefined, url: string | null, plan?: string | null): Cell | undefined {
  const words = (text ?? "").replace(/\s+/g, " ").trim();
  if (words === "" || isPlaceholderCell(words)) return undefined;
  const named = (plan ?? "").replace(/\s+/g, " ").trim();
  return named === "" ? { text: words, url } : { text: words, url, plan: named };
}

/** A price an offering lists: an amount, or the one word that says it costs nothing. */
const isPrice = (text: string): boolean => PRICE_RE.test(text) || /^\s*(?:free|kostenlos|gratis)\s*$/i.test(text);

/** The business's own row: the priced offering the page's topic is about, else the one named after the business, else no price. */
function ownOption(pack: TablePack): Option {
  const offerings = pack.profile?.knowledge?.offerings ?? [];
  const topic = topicWords([pack.target.question, ...pack.target.searches].join(" "));
  const shared = (offering: (typeof offerings)[number]): number => [...topicWords(offering.name)].filter((word) => topic.has(word)).length;
  // On a page that lists products like the business's, the business's own product is the offering named after it.
  const own = new Set([pack.business.name ?? "", (pack.business.domain || "").split(".")[0] ?? ""].map((name) => name.trim().toLowerCase()).filter(Boolean));
  const listed = offerings.filter((offering) => offering.prices.some(isPrice));
  const priced = listed.filter((offering) => shared(offering) > 0).sort((left, right) => shared(right) - shared(left))[0] ?? listed.find((offering) => own.has(offering.name.trim().toLowerCase()));
  const price = priced?.prices.find(isPrice);
  const described = priced !== undefined && priced.features.length > 0 ? priced : offerings.find((offering) => offering.features.length > 0);
  return {
    domain: pack.business.domain,
    name: pack.business.name ?? pack.business.domain,
    own: true,
    readAt: [],
    cells: {
      pricing: cell(price, priced !== undefined && isUrl(priced.from) ? priced.from : null),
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

function rivalOption(pack: TablePack, domain: string): Option {
  const claims = pack.claims.filter((claim) => claim.product === domain);
  const pricing = claims.filter((claim) => claim.kind === CLAIM_KIND.pricing);
  // A figure as its page states it; else, where the page says the price is agreed with the vendor,
  // that — never a pricing-page line that states neither ("Trusted by 3000+ brands"). Of several
  // figures the one the page starts from, its pricing page's over any other's. With none, a line
  // about one plan ("Enterprise: custom") names the plan that is priced on request.
  const current = pricing.filter((claim) => PRICE_RE.test(claim.passage) && !RETIRED_RE.test(claim.passage));
  const listed = current.filter((claim) => PRICE_PAGE_RE.test(claim.url));
  const figures = listed.length > 0 ? listed : current;
  const priced = [...figures.filter((claim) => FROM_RE.test(claim.passage)), ...figures].find((claim) => priceOf(pack, claim.passage, rivalName(pack, domain), claim.plan) !== undefined);
  const custom = priced === undefined ? (pricing.find((claim) => CUSTOM_RE.test(claim.passage) && !ONE_PLAN_RE.test(claim.passage)) ?? pricing.find((claim) => ONE_PLAN_RE.test(claim.passage))) : undefined;
  const onRequest = custom === undefined ? undefined : (custom.plan ?? ONE_PLAN_RE.exec(custom.passage)?.[0]);
  // What it does: said of the product by name, on a page that is not its
  // price list, where the pack holds such a claim.
  const name = rivalName(pack, domain).toLowerCase();
  const features = claims.filter((claim) => claim.kind === CLAIM_KIND.does);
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
    readAt: claims.map((claim) => claim.readAt),
    ...((priced ?? custom) === undefined ? {} : { pricedAt: (priced ?? custom)!.readAt }),
    cells: {
      pricing:
        priced !== undefined
          ? cell(priceOf(pack, priced.passage, rivalName(pack, domain), priced.plan), priced.url)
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
  const linked = held.url === null ? text : `[${text}](${held.url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20")})`;
  // The tier the cell shows, in its page's own words, where the claim does not already say it.
  const plan = held.plan?.replace(/[[\]|]/g, "");
  return plan === undefined || text.toLowerCase().includes(plan.toLowerCase()) ? linked : `${plan}: ${linked}`;
}

/**
 * The comparison table a listicle's pack gives, or `null` where it holds no
 * comparison: no fact for the business's own row, or fewer than `minRivals`
 * rivals with one.
 */
export function comparisonTable(pack: TablePack, minRivals: number): ComparisonTable | null {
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
    const kept = criteria.filter((criterion) => options.filter((option) => option.cells[criterion] === undefined).length * 2 <= options.length);
    const filled = options.filter((option) => kept.some((criterion) => option.cells[criterion] !== undefined));
    if (kept.length === criteria.length && filled.length === options.length) break;
    criteria = kept;
    options = filled;
  }
  const counted = options.filter((option) => option.baseline !== true);
  if (criteria.length === 0 || options[0]?.own !== true || counted.length - 1 < minRivals) return null;

  const whole = options.every((option) => criteria.every((criterion) => option.cells[criterion] !== undefined));
  const row = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
  const header = whole ? criteria.map((criterion) => say(pack, HEADER[criterion])) : [say(pack, "body.table.stated")];
  const rows = options.map((option) => {
    const held = criteria.flatMap((criterion) => {
      const value = option.cells[criterion];
      return value === undefined ? [] : [{ criterion, value }];
    });
    return row([
      (option.baseline === true ? say(pack, "body.table.baseline", { name: option.name }) : option.name).replace(/\|/g, "/"),
      // Every criterion a column, or — where an option lacks one — one cell
      // an option, each saying which criteria it states.
      ...(whole ? held.map((each) => written(each.value)) : [held.map((each) => `${say(pack, HEADER[each.criterion])}: ${written(each.value)}`).join(" · ")]),
    ]);
  });
  const markdown = [row([say(pack, "body.table.option"), ...header]), row(["---", ...header.map(() => "---")]), ...rows].join("\n");
  // What the page pass would take a row or a column out of is not a table
  // this page can stand on.
  if (completeTables(markdown) !== markdown) return null;
  // ISO dates sort as text. Prices are checked when the pages the price cells cite were read; a table without
  // prices is dated by every page it stands on.
  const priced = criteria.includes("pricing") ? options.flatMap((option) => (option.cells.pricing === undefined || option.pricedAt === undefined ? [] : [option.pricedAt])) : [];
  const oldest = (priced.length > 0 ? priced : options.flatMap((option) => option.readAt)).sort()[0] ?? pack.builtAt;
  // Nothing here converts, so a table of more than one currency says so.
  const currencies = new Set(criteria.includes("pricing") ? options.flatMap((option) => [...currenciesOf(option.cells.pricing?.text ?? "")]) : []);
  return {
    markdown,
    checked: say(pack, "body.table.checked", { date: dayIn(pack.locale?.language ?? "en", new Date(oldest)) }),
    currencies: currencies.size > 1 ? say(pack, "body.table.currencies") : null,
    options: counted.map((option) => option.name),
    rows: options.map(({ domain, name, own }) => ({ domain, name, own })),
    baseline: baseline === undefined ? null : rivalName(pack, baseline.domain),
  };
}

const ROW_RE = /^[ \t]*\|.*\|[ \t]*$/;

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
  const section = lines.slice(at + 1, end).filter((line) => !ROW_RE.test(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const [opening, ...rest] = section.split(/\n{2,}/);
  const body = [opening ?? "", table, ...rest, last ?? ""].filter((block) => block.trim() !== "").join("\n\n");
  return [...lines.slice(0, at + 1), "", body, "", ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}
