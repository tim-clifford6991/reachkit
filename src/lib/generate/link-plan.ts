// SPEC §7 *A live page changes four ways only*: which live page of ours links which, planned each day over every live
// page, so one that found no neighbour the day it went live finds one later. The page with the fewest links in goes
// first; it is linked from the nearest page whose words already name it, else, while it is short of links, from the
// nearest page whose See also list has room. A page neither can link waits, and takes none of the run's places. A run
// gives a page one link in and one link out at most, and changes none the customer holds. Pure, 0¢.
import { CROSS_LINKS, LINK_BACKS_A_RUN } from "@/lib/config/constants";
import { copyIn } from "@/lib/presentation/copy/translated";
import { SHAPES, languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import type { Candidate } from "@/lib/opportunities/derive/candidate";
import { addressKey, refreshOfPage, type OwnLivePage } from "@/lib/opportunities/refresh";
import { withListed } from "./links/apply";
import { linkTextProblem, sameWord } from "./links/text";
import { linksOf, renderOf, splitSentences } from "./rules/text";

/** How alike two pages' words are, from 0 to 1, before one may be linked from the other. */
const NEAR_MIN = 0.1;
/** The nearest pages whose words are searched for a mention of a page. */
const MENTION_PAGES = 25;
const SOURCES_RE = /^##[ \t]+(?:sources|references|quellen)[ \t]*$/i;
/** A line no link is put on: a heading, a quote, a table row, a fence. */
const CLOSED_RE = /^\s*(?:#|>|\||:::|```|~~~)/;
const WORD_RE = /[\p{L}\p{N}]+/gu;
const LINK_RE = /\[([^\]\n]*)\]\(([^)\s]+)\)/g;

/** The words a page's search is about: no stop word, question word, "best" or year. */
function subjectOf(text: string, language: Language): string[] {
  const pack = languagePack(language), asks = new RegExp(`^(?:${pack.title.asksStart})$`, "i");
  return [...new Set((text.toLowerCase().match(WORD_RE) ?? []).filter((word) => !pack.stopWords.has(word) && !asks.test(word) && !SHAPES.best.test(word) && !/^(?:\d|(?:19|20)\d\d)$/.test(word)))];
}

interface Named {
  /** Where the words stand in the body. */
  from: number;
  to: number;
}

/** Words already in the body that say the whole of `subject` and nothing else, in a sentence with no link yet; `null`
 *  where none do. `longer` holds the words that beside them would name another page's subject, `used` the labels other
 *  pages link it by. */
function namedIn(markdown: string, a: { subject: readonly string[]; longer: readonly string[]; used: ReadonlySet<string>; language: Language }): Named | null {
  const { stopWords } = languagePack(a.language), has = (words: readonly string[], word: string) => words.some((other) => sameWord(other, word));
  let at = 0, boxed = false, fenced = false, begun = false;
  for (const line of markdown.split("\n")) {
    const start = at;
    at += line.length + 1;
    if (SOURCES_RE.test(line)) return null;
    if (/^##[ \t]/.test(line)) begun = true;
    if (/^\s*:::/.test(line)) boxed = /^\s*:::[ \t]*\w/.test(line);
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    if (!begun || boxed || fenced || CLOSED_RE.test(line)) continue;
    let from = 0;
    for (const sentence of splitSentences(line)) {
      const offset = line.indexOf(sentence, from);
      if (offset < 0) break;
      from = offset + sentence.length;
      if (linksOf(sentence).length > 0 || /[`<"“”„]/.test(sentence)) continue;
      const words = [...sentence.matchAll(WORD_RE)].map((match) => ({ text: match[0].toLowerCase(), from: match.index, to: match.index + match[0].length }));
      const joined = (left: number) => /^[ \-–'’]$/.test(sentence.slice(words[left]!.to, words[left + 1]?.from ?? words[left]!.to));
      for (let first = 0; first < words.length; first++) {
        if (!has(a.subject, words[first]!.text)) continue;
        let last = first, end = -1;
        const said = new Set<string>();
        for (; last < words.length; last++) {
          const { text } = words[last]!, own = a.subject.filter((word) => sameWord(word, text));
          if (own.length === 0 && !stopWords.has(text)) break;
          for (const word of own) said.add(word);
          if (own.length > 0) end = last;
          if (said.size === a.subject.length || !joined(last)) break;
        }
        if (said.size < a.subject.length) continue;
        const label = sentence.slice(words[first]!.from, words[end]!.to);
        const beside = [first > 0 && joined(first - 1) ? words[first - 1]!.text : "", joined(end) ? words[end + 1]!.text : ""];
        if (beside.some((word) => word !== "" && has(a.longer, word)) || a.used.has(label.toLowerCase()) || linkTextProblem(label) !== null) continue;
        return { from: start + offset + words[first]!.from, to: start + offset + words[end]!.to };
      }
    }
  }
  return null;
}

interface Known {
  page: OwnLivePage;
  key: string;
  title: string;
  /** What the page is about by its search, the words a mention of it says. */
  subject: string[];
  /** Our other live pages its text links, each with the words it links them by. */
  links: Map<string, string[]>;
}

function knownOf(pages: readonly OwnLivePage[], language: Language): Known[] {
  const keys = new Set(pages.map((page) => addressKey(page.url)));
  return pages.map((page) => {
    const key = addressKey(page.url), search = page.row.targetQuery ?? "", title = (page.title ?? "").trim() || search;
    const links = new Map<string, string[]>();
    for (const [, label, href] of (page.markdown ?? "").matchAll(LINK_RE)) {
      const link = addressKey(href!);
      if (link !== key && keys.has(link)) links.set(link, [...(links.get(link) ?? []), label!.toLowerCase()]);
    }
    return { page, key, title, subject: subjectOf(search, language), links };
  });
}

/** How near two pages are in meaning: the angle between their words, each weighed by how often the page says it and how
 *  few of the site's pages do. */
function nearness(pages: readonly OwnLivePage[], language: Language): (from: OwnLivePage, to: OwnLivePage) => number {
  const { stem, stopWords } = languagePack(language), counted = new Map<OwnLivePage, Map<string, number>>(), carriers = new Map<string, number>();
  for (const page of pages) {
    const counts = new Map<string, number>(), text = `${`${page.title ?? ""} ${page.row.targetQuery ?? ""} `.repeat(3)}${renderOf(page.markdown ?? "")}`;
    for (const word of text.toLowerCase().match(WORD_RE) ?? []) if (!stopWords.has(word)) counts.set(stem(word), (counts.get(stem(word)) ?? 0) + 1);
    for (const word of counts.keys()) carriers.set(word, (carriers.get(word) ?? 0) + 1);
    counted.set(page, counts);
  }
  const vectors = new Map([...counted].map(([page, counts]) => {
    const weighed = [...counts].map(([word, count]) => [word, (1 + Math.log(count)) * Math.log((pages.length + 1) / carriers.get(word)!)] as const);
    const length = Math.hypot(...weighed.map(([, weight]) => weight)) || 1;
    return [page, new Map(weighed.map(([word, weight]) => [word, weight / length]))] as const;
  }));
  return (from, to) => [...vectors.get(to)!].reduce((sum, [word, weight]) => sum + weight * (vectors.get(from)!.get(word) ?? 0), 0);
}

const labelsIn = (known: readonly Known[], key: string): Set<string> => new Set(known.flatMap((each) => each.links.get(key) ?? []));

const listedIn = (markdown: string, link: { url: string; title: string }, language: Language) => withListed(markdown, copyIn(language, "body.related.lead"), { url: link.url, label: link.title });

/** `source`'s body with one link to the live page at `link`, and the words added: on words that already name it, else as a
 *  line of its See also list; `null` where neither can take it. */
export function withLink(pages: readonly OwnLivePage[], source: OwnLivePage, link: { url: string; title: string }, language: Language): { markdown: string; added: string } | null {
  const known = knownOf(pages, language), key = addressKey(link.url), target = known.find((each) => each.key === key), body = source.markdown ?? "";
  const named = target === undefined ? null : mentionIn(known, source, target, labelsIn(known, key), language);
  if (named === null) return listedIn(body, link, language);
  const added = `[${body.slice(named.from, named.to)}](${link.url})`;
  return { markdown: `${body.slice(0, named.from)}${added}${body.slice(named.to)}`, added };
}

function mentionIn(known: readonly Known[], source: OwnLivePage, target: Known, used: ReadonlySet<string>, language: Language): Named | null {
  if (target.subject.length === 0) return null;
  const longer = known.filter((each) => each !== target && target.subject.every((word) => each.subject.some((other) => sameWord(other, word)))).flatMap((each) => each.subject.filter((word) => !target.subject.some((own) => sameWord(own, word))));
  return namedIn(source.markdown ?? "", { subject: target.subject, longer, used, language });
}

/** The links one run adds. `busy` holds each page with an update open and the page that update links, `tried` the `from>to` pairs a run ended without a link. */
export function linkPlan(pages: readonly OwnLivePage[], a: { at: Date; language: Language; busy: ReadonlyMap<string, string | null>; tried: ReadonlySet<string> }): Candidate[] {
  const known = knownOf(pages, a.language), plan: Candidate[] = [], spent = new Set(a.busy.keys()), awaited = new Set(a.busy.values());
  const near = nearness(pages, a.language);
  const linksIn = new Map(known.map((to) => [to, known.filter((from) => from.links.has(to.key)).length]));
  for (const to of [...known].sort((x, y) => linksIn.get(x)! - linksIn.get(y)! || y.page.publishedAt.getTime() - x.page.publishedAt.getTime())) {
    if (plan.length >= LINK_BACKS_A_RUN) break;
    // Its next link waits for the last to land, so no two pages link it by the same words.
    if (awaited.has(to.key)) continue;
    const used = labelsIn(known, to.key);
    const from = known
      .filter((each) => each !== to && each.page.held == null && each.page.row.targetQuery !== null && !spent.has(each.key) && !each.links.has(to.key) && each.links.size < CROSS_LINKS.PAGE_MAX && !a.tried.has(`${each.key}>${to.key}`))
      .map((each) => ({ each, near: near(each.page, to.page) }))
      .filter((each) => each.near >= NEAR_MIN)
      .sort((x, y) => y.near - x.near);
    const source = from.slice(0, MENTION_PAGES).find(({ each }) => mentionIn(known, each.page, to, used, a.language) !== null) ?? (linksIn.get(to)! < CROSS_LINKS.BACK_PAGES_MAX ? from.find(({ each }) => listedIn(each.page.markdown ?? "", { url: to.page.url, title: to.title }, a.language) !== null) : undefined);
    if (source === undefined) continue;
    spent.add(source.each.key);
    plan.push(refreshOfPage(source.each.page, "link", a.at, { url: to.page.url, title: to.title }));
  }
  return plan;
}
