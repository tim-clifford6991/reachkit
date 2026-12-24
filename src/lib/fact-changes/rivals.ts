// A rival's price, plan or limit our live pages took from the rival's own page: that page is read again at 0¢, and what it
// no longer states is a changed fact, found in code and corrected as the business's own is (`./correct.ts`). A page that
// does not read, sends its reader home or shows no price changes nothing.
import { RESEARCH, RIVAL_PAGES_REREAD } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { readPage } from "@/lib/generate/pipeline/read-page";
import { sameSite } from "@/lib/generate/pipeline/source-tier";
import { rivalsNamedIn, type NamedRival } from "@/lib/generate/rules/rivals";
import { linksOf, renderOf, sentencesOf, sourceBlocksOf, splitSentences, withoutReferenceLists } from "@/lib/generate/rules/text";
import { hostOf } from "@/lib/host";
import type { Language } from "@/lib/locale/locales";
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
  const urls = [...new Set(claims.filter((claim) => claim.plan !== null || figuresIn(claim.passage, language).length > 0).map((claim) => claim.url))].sort();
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

/** The passage as the page words it now, only its figures changed; `null` where it is not there, or there twice. */
function reworded(passage: string, text: string): string | null {
  const parts = squash(passage).split(/\d(?:[\d.,]*\d)?/);
  if (parts.join("").replace(/[^\p{L}]/gu, "").length < 4) return null;
  const found = new Set([...text.matchAll(new RegExp(parts.map(escapeRegExp).join("\\d(?:[\\d.,]*\\d)?"), "gu"))].map((match) => match[0]));
  return found.size === 1 ? [...found][0]! : null;
}

/** A plan's name as a name: a single word only with its capital, so "team" in a sentence is no plan. */
const namesPlan = (text: string, plan: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(plan)}(?![\\p{L}\\p{N}])`, /\s/.test(plan) ? "iu" : "u").test(text) && plan !== plan.toLowerCase().replace(/\s/g, "");

/** What the page says now beside the plan's name, up to the next plan's; `null` where it gives no figure like it, or two answers. */
function besidePlan(plan: string, others: readonly string[], text: string, like: Figure, language: Language): string | null {
  const found = new Map<string, string>();
  for (const { index } of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(plan)}(?![\\p{L}\\p{N}])`, "gu"))) {
    const next = others.map((other) => text.indexOf(other, index + plan.length)).filter((at) => at > 0);
    const words = text.slice(index, Math.min(index + 120, ...next)).replace(/\s+\S*$/, "");
    const values = figuresIn(words, language).filter((figure) => figure.kind === like.kind && figure.key === like.key).map((figure) => figure.values[0]!);
    if (values.length > 0) found.set(values.join("/"), found.get(values.join("/")) ?? words);
  }
  return found.size === 1 ? [...found.values()][0]! : null;
}

/** What the rivals' own pages no longer state of the claims our live pages cite: one change a figure, or a plan that is gone.
 *  A figure any page of that rival read this week still states stands, and a limit is changed only where a new one is given. */
export function rivalChanges(siteId: string, claims: readonly CitedClaim[], reads: ReadonlyMap<string, RivalRead>, rivals: readonly NamedRival[], language: Language): FactChange[] {
  const found = new Map<string, { change: FactChange; since: string }>();
  for (const claim of claims) {
    const read = reads.get(claim.url);
    if (read === undefined || read.readAt <= claim.readAt || read.text.includes(squash(claim.passage))) continue;
    const mine = claims.filter((other) => other.product === claim.product);
    const all = [...new Set(mine.flatMap((other) => reads.get(other.url)?.text ?? []))].join("\n");
    const stated = figuresIn(all, language, true), priced = figuresIn(read.text, language, true).some((figure) => figure.kind === "price");
    const gone = figuresIn(claim.passage, language).filter((figure) => !stated.some((other) => same(figure, other)));
    const of = { domain: claim.product, name: rivals.find((rival) => rival.domain === claim.product)?.name ?? null };
    const add = (change: Omit<FactChange, "key" | "was" | "url" | "readAt" | "of">, exact: boolean): void => {
      const id = [claim.product, change.kind, change.unit, change.kind === "offering" ? change.old[0] : change.old.join("/")].join("|"), held = found.get(id);
      const since = held !== undefined && held.since > claim.readAt ? held.since : claim.readAt;
      // One plan gone is one change, with every figure our pages took from it.
      if (held !== undefined && change.kind === "offering") return void Object.assign(held, { since, change: { ...held.change, old: [...new Set([...held.change.old, ...change.old])] } });
      if (held !== undefined && (held.change.of!.exact || (held.change.now !== "" && !exact))) return void (held.since = since);
      found.set(id, { since, change: { ...change, key: "", was: claim.passage, url: read.url, readAt: read.readAt, of: { ...of, exact } } });
    };
    if (claim.plan !== null && priced && !fold(all).includes(fold(claim.plan))) {
      add({ kind: "offering", unit: "", old: [claim.plan, ...gone.map((figure) => figure.raw)], now: "" }, false);
      continue;
    }
    for (const figure of gone) {
      const like = (words: string | null) => (words !== null && figuresIn(words, language).some((other) => other.kind === figure.kind && other.key === figure.key) ? words : null);
      const exact = like(reworded(claim.passage, read.text));
      const others = [...new Set(mine.flatMap((other) => (other.plan === null || other.plan === claim.plan ? [] : [other.plan])))];
      const now = exact ?? (claim.plan === null ? null : besidePlan(claim.plan, others, read.text, figure, language));
      if (now === null && (figure.kind !== "price" || !figuresIn(read.text, language, true).some((other) => other.kind === "price" && other.key === figure.key))) continue;
      add({ kind: figure.kind, unit: figure.key, old: figure.values, now: now ?? "" }, exact !== null);
    }
  }
  // Keyed on what stopped being true and the newest read that held it, so a price that comes back and goes again is a new change.
  // Figures one reworded sentence changed together are one change.
  for (const [id, { change, since }] of [...found]) {
    const first = change.now === "" ? undefined : [...found].find(([other, held]) => other < id && held.change.now === change.now && held.change.url === change.url && held.change.kind === change.kind && held.change.unit === change.unit);
    if (first === undefined) continue;
    Object.assign(first[1], { since: since > first[1].since ? since : first[1].since, change: { ...first[1].change, old: [...new Set([...first[1].change.old, ...change.old])].sort() } });
    found.delete(id);
  }
  return [...found].map(([id, { change, since }]) => ({ ...change, key: hash([siteId, id, since]) }));
}

/** Every place of one live version that states a rival's changed fact as that rival's: it names it, links it, or stands in its
 *  section, row or column with nobody else named or linked. Only a place that gives the one figure the rival reworded nothing around is swapped at 0¢. */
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
    const dropped = change.kind === "offering" ? figuresIn(change.old.slice(1).join(" ; "), language) : [];
    /** How a place stating the old fact is corrected; `null` where it does not state it. */
    const fixOf = (text: string): Mention["fix"] | null => {
      const figures = figuresIn(text, language, true);
      if (change.kind === "offering") return namesPlan(renderOf(text), change.old[0]!) || figures.some((figure) => dropped.some((old) => same(figure, old))) ? "call" : null;
      const old = figures.filter((figure) => like(figure) && figure.values.some((value) => change.old.includes(value)));
      if (old.length === 0 || figures.some((figure) => replaced.some((now) => same(figure, now)))) return null;
      const alone = figures.filter((figure) => figure.kind === change.kind && (change.kind === "price" || figure.key === change.unit)).length === 1;
      // A count beside a list may count that list, which a new number would contradict.
      const listed = change.kind === "count" && (text.match(/,\s/g) ?? []).length > 1, { raw } = old[0]!;
      return of.exact && fresh.length === 1 && alone && !listed && once(raw, text) && !/%/.test(text) && !other(text) ? { swap: text.replace(raw, raw.replace(NUMBER, NUMBER.exec(fresh[0]!.raw)![0])) } : "call";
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
