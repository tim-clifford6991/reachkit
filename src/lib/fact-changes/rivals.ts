// A rival's price, plan or limit our live pages took from the rival's own page: that page is read again at 0¢, and the
// same sentence with one new figure, on two weekly readings in a row, is a changed fact, found in code and corrected as the
// business's own is (`./correct.ts`). Anything less certain changes nothing.
import { RESEARCH, RIVAL_PAGES_REREAD, RIVAL_READINGS_APART_DAYS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { readPage } from "@/lib/generate/pipeline/read-page";
import { sameSite } from "@/lib/generate/pipeline/source-tier";
import { rivalsNamedIn, type NamedRival } from "@/lib/generate/rules/rivals";
import { linksOf, renderOf, sentencesOf, sourceBlocksOf, splitSentences, withoutReferenceLists } from "@/lib/generate/rules/text";
import { hostOf } from "@/lib/host";
import { languagePack } from "@/lib/locale/language";
import { LANGUAGES, type Language } from "@/lib/locale/locales";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { figuresIn, type Figure } from "@/lib/market/prompts/misstated";
import { namesSite, says } from "@/lib/measure/drivers";
import { escapeRegExp } from "@/lib/regexp";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { fold, hash, squash, type FactChange } from "./detect";
import { ITEM_MARK, TABLE_ROW, TABLE_RULE, type LiveWords, type Mention, type Whose } from "./match";

/** A claim a live page took word for word from `product`'s own page. */
export interface CitedClaim {
  url: string;
  passage: string;
  readAt: string;
  product: string;
  plan: string | null;
}

/** A new sentence one weekly reading gave in place of a claim, kept until the next reading agrees or does not. */
export interface Reading {
  url: string;
  was: string;
  now: string;
  readAt: string;
}

/** What one live page's served version cites of rivals, and the first readings it holds. */
export interface CitedPage {
  draftId: string;
  claims: CitedClaim[];
  seen: Reading[];
}

/** One cited page as it reads now. */
interface RivalRead {
  url: string;
  text: string;
  readAt: string;
}

/** A figure's digits alone: the words and the sign around them stay the page's. */
const NUMBER = /\d(?:[\d.,]*\d)?/;

const pathOf = (url: string): string => new URL(url).pathname;

/** Each cited page read again, by the address the claims cite: at most `RIVAL_PAGES_REREAD` a pass, in turn from week to week. */
export async function rereadRivals(cost: CostContext, claims: readonly CitedClaim[], language: Language, now: Date): Promise<Map<string, RivalRead>> {
  const urls = [...new Set(claims.filter((claim) => figuresIn(claim.passage, language).length > 0).map((claim) => claim.url))].sort();
  const from = urls.length <= RIVAL_PAGES_REREAD ? 0 : (Math.floor(now.getTime() / (7 * DAY_MS)) * RIVAL_PAGES_REREAD) % urls.length;
  const due = [...urls, ...urls].slice(from, from + Math.min(RIVAL_PAGES_REREAD, urls.length));
  const reads = new Map<string, RivalRead>();
  for (let at = 0; at < due.length; at += RESEARCH.followAtOnce) {
    await Promise.all(due.slice(at, at + RESEARCH.followAtOnce).map(async (url) => {
      const page = await readPage(cost, url, undefined, 1);
      if (page === null || registrableDomain(page.url) !== registrableDomain(url) || (pathOf(page.url) === "/" && pathOf(url) !== "/")) return;
      reads.set(url, { url: page.url, text: squash(`${page.text} ${page.rest ?? ""}`), readAt: page.readAt });
    }));
  }
  return reads;
}

const same = (one: Figure, other: Figure): boolean => one.kind === other.kind && one.key === other.key && one.values.some((value) => other.values.includes(value));

/** The words on each side of a figure that may say it is another price: how it is billed, an offer, a currency. */
const BESIDE = 120;
const CURRENCY = /(?<!\p{L})\p{Lu}{1,3}\p{Sc}|\p{Sc}|\b[A-Z]{3}\b/gu;
const CODES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

/** Whether the words around the new sentence bill it by another period, make it an offer or price it in another currency than the old one says. */
function otherTerms(around: string, passage: string): boolean {
  // A rival's page may be in another language than ours.
  const terms = (Object.keys(LANGUAGES) as Language[]).map((language) => languagePack(language).priceTerms), periods = terms.flatMap((each) => each.periods);
  const word = (words: string, text: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, "iu").test(text);
  const currencies = (text: string) => (text.match(CURRENCY) ?? []).filter((mark) => !/^[A-Z]{3}$/.test(mark) || CODES.has(mark));
  return terms.some(({ offer }) => word(offer, around)) || /%/.test(around) || periods.some((period) => word(period, around) && !word(period, passage)) || currencies(around).some((mark) => !currencies(passage).includes(mark));
}

/** The passage as the page words it now with one figure changed and nothing else; `null` in any doubt. */
function reworded(claim: CitedClaim, text: string, language: Language): { now: string; old: Figure; fresh: Figure } | null {
  const passage = squash(claim.passage), parts = passage.split(new RegExp(NUMBER, "g"));
  if (parts.join("").replace(/[^\p{L}]/gu, "").length < 4 || (claim.plan !== null && !fold(passage).includes(fold(claim.plan)))) return null;
  const found = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}\\p{Sc}])${parts.map(escapeRegExp).join(NUMBER.source)}(?![\\p{L}\\p{N}])`, "gu"))], now = found[0]?.[0];
  if (now === undefined || found.some((match) => match[0] !== now || otherTerms(text.slice(Math.max(0, match.index - BESIDE), match.index + now.length + BESIDE), passage))) return null;
  const numbers = (words: string): string[] => words.match(new RegExp(NUMBER, "g")) ?? [], were = figuresIn(passage, language), are = figuresIn(now, language);
  const [old, ...more] = were.filter((figure) => !are.some((other) => same(figure, other))), [fresh, ...others] = are.filter((figure) => !were.some((other) => same(figure, other)));
  if (old === undefined || fresh === undefined || more.length + others.length > 0 || old.kind !== fresh.kind || old.key !== fresh.key) return null;
  return numbers(passage).filter((number, at) => number !== numbers(now)[at]).length === 1 ? { now, old, fresh } : null;
}

/** What the rivals' own pages now say in place of a figure our live pages cite: a change once two weekly readings in a row
 *  give the same new sentence, else a first reading to keep (`seen`). A figure any page of that rival still states stands,
 *  and two new figures for one old one change nothing. */
export function rivalChanges(siteId: string, pages: readonly CitedPage[], reads: ReadonlyMap<string, RivalRead>, rivals: readonly NamedRival[], language: Language): { changes: FactChange[]; seen: Map<string, Reading[]> } {
  const found = new Map<string, { change: FactChange; since: string }>(), given = new Map<string, Set<string>>(), seen = new Map<string, Reading[]>();
  const claims = pages.flatMap((page) => page.claims);
  const statedBy = new Map([...new Set(claims.map((claim) => claim.product))].map((product) => [product, figuresIn([...new Set(claims.filter((claim) => claim.product === product).flatMap((claim) => reads.get(claim.url)?.text ?? []))].join("\n"), language, true)]));
  for (const page of pages) {
    const kept: Reading[] = [];
    for (const claim of page.claims) {
      const read = reads.get(claim.url), held = page.seen.find((reading) => reading.url === claim.url && reading.was === claim.passage);
      if (read === undefined) {
        if (held !== undefined) kept.push(held);
        continue;
      }
      const news = read.readAt <= claim.readAt || read.text.includes(squash(claim.passage)) ? null : reworded(claim, read.text, language);
      if (news === null || statedBy.get(claim.product)!.some((figure) => same(figure, news.old))) continue;
      const first = held?.now === news.now ? held : { url: claim.url, was: claim.passage, now: news.now, readAt: read.readAt };
      kept.push(first);
      const id = [claim.product, news.old.kind, news.old.key, news.old.values.join("/")].join("|");
      given.set(id, (given.get(id) ?? new Set()).add(news.fresh.values.join("/")));
      if (Date.parse(read.readAt) - Date.parse(first.readAt) < RIVAL_READINGS_APART_DAYS * DAY_MS) continue;
      const before = found.get(id), since = before !== undefined && before.since > claim.readAt ? before.since : claim.readAt;
      const of = { domain: claim.product, name: rivals.find((rival) => rival.domain === claim.product)?.name ?? null };
      found.set(id, { since, change: before?.change ?? { key: "", kind: news.old.kind, unit: news.old.key, old: news.old.values, was: claim.passage, now: news.now, url: read.url, readAt: read.readAt, of } });
    }
    if (JSON.stringify(kept) !== JSON.stringify(page.seen)) seen.set(page.draftId, kept);
  }
  // Keyed on what stopped being true and the newest read that held it, so a price that comes back and goes again is a new change.
  return { changes: [...found].flatMap(([id, { change, since }]) => (given.get(id)!.size > 1 ? [] : [{ ...change, key: hash([siteId, id, since]) }])), seen };
}

/** Every place of one live version that states a rival's changed fact as that rival's: it names it, links it, or stands in its
 *  section, row or column with nobody else named or linked. Only a place that gives that one figure is swapped at 0¢. */
export function rivalMentions(words: LiveWords, changes: readonly FactChange[], whose: Whose, language: Language): Mention[] {
  const out: Mention[] = [], body = withoutReferenceLists(words.body), rows = words.body.split("\n").filter((line) => TABLE_ROW.test(line)).join("\n");
  const once = (text: string, held: string) => held.split(text).length === 2;
  for (const change of changes) {
    const { of } = change;
    if (of === undefined) continue;
    const own = new Set([of.domain, of.domain.split(".")[0]!, of.name ?? ""].map(fold));
    // A link to any other site marks the place as another company's too.
    const other = (text: string) => namesSite(renderOf(text), whose.name, whose.domain) || whose.rivals.some((rival) => !own.has(fold(rival)) && says(renderOf(text), rival)) || linksOf(text).some((link) => !sameSite(hostOf(link), of.domain));
    const theirs = (text: string) => rivalsNamedIn(renderOf(text), [of]).length > 0 || linksOf(text).some((link) => sameSite(hostOf(link), of.domain));
    const like = (figure: Figure) => figure.kind === change.kind && figure.key === change.unit;
    const fresh = [...new Map(figuresIn(change.now, language).filter(like).map((figure) => [figure.values.join("/"), figure])).values()];
    const was = figuresIn(change.was, language, true), replaced = fresh.filter((figure) => !was.some((old) => same(old, figure)));
    /** How a place stating the old fact is corrected; `null` where it does not state it. */
    const fixOf = (text: string): Mention["fix"] | null => {
      const figures = figuresIn(text, language, true);
      const old = figures.filter((figure) => like(figure) && figure.values.some((value) => change.old.includes(value)));
      if (old.length === 0 || figures.some((figure) => replaced.some((now) => same(figure, now)))) return null;
      const alone = figures.filter((figure) => figure.kind === change.kind && (change.kind === "price" || figure.key === change.unit)).length === 1;
      // A count beside a list may count that list, which a new number would contradict.
      const listed = change.kind === "count" && (text.match(/,\s/g) ?? []).length > 1, { raw } = old[0]!;
      return fresh.length === 1 && alone && !listed && once(raw, text) && !/%/.test(text) && !other(text) ? { swap: text.replace(raw, raw.replace(NUMBER, NUMBER.exec(fresh[0]!.raw)![0])) } : "call";
    };
    const add = (place: Mention["place"], text: string, scoped = false): void => {
      const fix = theirs(text) || (scoped && !other(text)) ? fixOf(text) : null;
      if (fix !== null && !out.some((held) => held.place === place && held.text === text && held.set === change.key)) out.push({ place, text, set: change.key, fix });
    };
    add("title", words.title);
    if (words.heading !== null) add("heading", words.heading);
    if (words.description !== null) add("description", words.description);
    for (const pair of words.faq) {
      add("question", pair.question);
      for (const sentence of sentencesOf(pair.answer)) add("answer", sentence.raw, theirs(pair.question) && !other(pair.question));
    }
    // A section is the rival's under a heading that names it and nobody else, down to the next heading.
    let section = false;
    for (const { raw } of sourceBlocksOf(body)) {
      if (/^\s*#{1,6}\s/.test(raw)) {
        section = theirs(raw) && !other(raw) && !/alternativ|\bvs\b|versus/i.test(raw);
        add("body", raw);
        continue;
      }
      const lines = raw.split("\n");
      if (!lines.some((line) => TABLE_ROW.test(line))) {
        for (const sentence of splitSentences(raw)) add("body", sentence.replace(ITEM_MARK, ""), section && !other(raw) && once(sentence, words.body));
        continue;
      }
      const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|"), header = TABLE_RULE.test(lines[1] ?? "") ? cellsOf(lines[0]!) : [];
      for (const line of lines.slice(header.length > 0 ? 2 : 0)) {
        const cells = cellsOf(line), labels = (at: number) => [cells[0]!, header[at] ?? ""];
        const stating = cells.flatMap((cell, at) => {
          const named = labels(at), fix = theirs(cell) || named.some(theirs) || (section && ![cell, ...named].some(other)) ? fixOf(cell.trim()) : null;
          return fix === null ? [] : [{ at, text: cell.trim(), fix }];
        });
        if (stating.length === 0) continue;
        const whole = out.some((held) => held.text === line.trim());
        // A cell another company's column may repeat is corrected as its whole row.
        if (!whole && stating.every((cell) => once(cell.text, rows))) {
          for (const { text, fix } of stating) if (!out.some((held) => held.place === "cell" && held.text === text && held.set === change.key)) out.push({ place: "cell", text, set: change.key, fix });
          continue;
        }
        const swapped = cells.map((cell, at) => stating.reduce((left, each) => (each.at === at && typeof each.fix === "object" ? left.replace(each.text, each.fix.swap) : left), cell));
        const earlier = out.some((held) => held.place === "cell" && line.includes(held.text));
        if (!earlier) out.push({ place: "body", text: line.trim(), set: change.key, fix: stating.every((cell) => cell.fix !== "call") ? { swap: `|${swapped.join("|")}|` } : "call" });
      }
    }
  }
  // A place two changes name is rewritten whole, for both.
  return out.map((mention) => (out.some((held) => held.set !== mention.set && held.place === mention.place && held.text === mention.text) ? { ...mention, fix: "call" as const } : mention));
}
