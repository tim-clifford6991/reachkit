// SPEC §7 (no link known to go nowhere; descriptive link text): holds a finished body to the link list `select.ts` chose.
//   1. Link text is held to `text.ts`: a bare figure takes in its words; an on-site link that says nothing of its page is
//      unwrapped, one elsewhere is named by its host.
//   2. An on-site link that is no chosen target, live page or fact source, or shares no word with its page, is unwrapped;
//      a relative one is made absolute, and a mention of a chosen or live page ("our … page") is linked.
//   3. Below `CROSS_LINKS.SITE_MIN` site links, the best of the rest and the nearest unreached pages are listed by name, at most `LISTED_MAX`.
// Links elsewhere are the hard rules' business. The result is the stored body, so every surface reads one string.
import { CROSS_LINKS } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import type { Language } from "@/lib/locale/locales";
import { saysWhen, whenSaid } from "../rules/when-said";
import { splitSentences } from "../rules/text";
import { onSite, urlKey, type LinkTarget } from "./select";
import { isSlogan, linkTextProblem, linkWords, resembles, sameWord, widenNumberLinks } from "./text";

/** The renderer's inline grammar, code spans first so a link written inside backticks stays code. */
const CODE_OR_LINK_RE = /(`[^`]+`)|\[([^\]\n]*)\]\(([^)\s]+)\)/g;
const FENCE_RE = /^```/;

export function applyLinks(
  markdown: string,
  a: {
    domain: string;
    targets: readonly LinkTarget[];
    /** Absent on a page that stands on research alone. */
    groundedUrl?: string;
    /** The customer's pages the facts were read from (SPEC §7): a link to one stands. */
    factUrls?: readonly string[];
    /** `false` appends no unreached page: for a line that is not the body, such as the closing. */
    appendMissing?: boolean;
    /** The heading of the business's own section the unreached pages are listed under; absent or not found, they close the body. */
    appendUnder?: string;
    /** The page's fixed words over the unreached pages; absent, they are listed bare. */
    appendLead?: string;
    /** The site's other live pages: one the body names ("our … page") is linked there. */
    live?: readonly { url: string; label: string }[];
    /** The older time-sensitive sources: a link to one is followed by its date, in the page's language, where its sentence says none. */
    dated?: { dated: readonly { url: string; ageAt: string }[]; language: Language };
  }
): string {
  const chosen = new Map<string, LinkTarget>();
  for (const target of a.targets) {
    const key = urlKey(target.url);
    if (key !== null && !chosen.has(key)) chosen.set(key, target);
  }
  const grounded = a.groundedUrl === undefined ? null : urlKey(a.groundedUrl);
  const sources = new Set((a.factUrls ?? []).map(urlKey));
  const linked = new Set<string>();
  const live = new Map<string, LinkTarget>();
  for (const page of a.live ?? []) {
    const key = urlKey(page.url);
    if (key !== null && !chosen.has(key)) live.set(key, { source: "known", url: page.url, label: page.label });
  }

  let inFence = false;
  const lines = markdown.split("\n").map((line) => {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    return widenNumberLinks(line).replace(CODE_OR_LINK_RE, (token: string, code: string | undefined, label: string, href: string, at: number, whole: string) => {
      if (code !== undefined) return token;
      const absolute = href.startsWith("/") && !href.startsWith("//") ? `https://${a.domain}${href}` : href;
      const problem = linkTextProblem(label);
      if (!onSite(absolute, a.domain)) {
        // A figure alone in a table cell stands; a source with no words is named by where it is.
        const host = problem === null || problem === "number" ? "" : hostOf(absolute);
        const kept = host === "" ? token : `[${host}](${href})`, old = a.dated?.dated.find((claim) => urlKey(claim.url) === urlKey(absolute));
        if (old === undefined || saysWhen(splitSentences(whole).find((each) => each.includes(token)) ?? whole, old.ageAt, a.dated!.language)) return kept;
        return whole[at + token.length] === ")" ? `${kept}, ${whenSaid(old.ageAt, a.dated!.language)}` : `${kept} (${whenSaid(old.ageAt, a.dated!.language)})`;
      }
      const key = urlKey(absolute);
      const target = key === null ? undefined : (chosen.get(key) ?? live.get(key));
      if (key !== null && target !== undefined) {
        if (problem !== null || rewordsSlogan(label, target) || !namesTarget(label, target)) return problem === "empty" ? "" : label;
        linked.add(key);
        return `[${label}](${safeHref(target.url)})`;
      }
      if (key !== null && (key === grounded || sources.has(key))) return problem === "empty" ? "" : token;
      return label;
    });
  });
  linkMentions(lines, [...chosen.values(), ...live.values()], linked);

  // The site's own pages the body reached, and how many more it is owed. The contact page is where a line leads, never a
  // page to read next.
  const related = a.targets.filter((target) => target.source !== "site" || target.purpose !== "contact");
  const reached = related.filter((target) => {
    const key = urlKey(target.url);
    return target.source === "site" && key !== null && linked.has(key);
  }).length;
  let owed = Math.max(0, CROSS_LINKS.SITE_MIN - reached);
  let listed = 0;
  const missing = related.filter((target) => {
    const key = urlKey(target.url);
    if (key === null || linked.has(key) || listed === CROSS_LINKS.LISTED_MAX) return false;
    if (target.source === "site") {
      if (owed === 0) return false;
      owed--;
    }
    linked.add(key);
    listed++;
    return true;
  });
  if (missing.length === 0 || a.appendMissing === false) return dedupeLinks(lines.join("\n"));

  const lead = a.appendLead === undefined ? [] : [`${a.appendLead}:`, "", ...liftLead(lines, a.appendLead)];
  const list = [...lead, ...missing.map(listItem)];
  const under = a.appendUnder === undefined ? -1 : lines.findIndex((line) => line.trim() === `## ${a.appendUnder}`);
  // The end of that section: the next H2, or the end of the body.
  const next = under < 0 ? -1 : lines.findIndex((line, index) => index > under && /^##[ \t]/.test(line));
  const end = next < 0 ? lines.length : next;
  const before = lines.slice(0, end).join("\n").replace(/\s+$/, "");
  const after = lines.slice(end).join("\n");
  return withLead(dedupeLinks(`${before}\n\n${list.join("\n")}\n${after === "" ? "" : `\n${after}`}`), a.appendLead);
}

/** The lead laid by the links `dedupeLinks` left under it: with none it goes, and with one it is a line, never a lone bullet. */
function withLead(markdown: string, lead: string | undefined): string {
  const lines = markdown.split("\n");
  const at = lead === undefined ? -1 : lines.lastIndexOf(`${lead}:`);
  const count = at < 0 ? -1 : lines.slice(at + 2).findIndex((line) => !LINK_ITEM_RE.test(line));
  if (count === 0) lines.splice(at, 2);
  if (count === 1) lines.splice(at, 3, `${lead}: ${lines[at + 2]!.replace(/^[ \t]*[-*+][ \t]+/, "")}`);
  return lines.join("\n");
}

/** The lines that stand as a body's lead block, its lead line included, and the block's links as list items; `null` where
 *  the body has none. */
function leadBlock(lines: readonly string[], lead: string): { at: number; count: number; items: string[] } | null {
  for (const [at, line] of lines.entries()) {
    const one = `- ${line.slice(lead.length + 2)}`;
    if (line.startsWith(`${lead}: `) && LINK_ITEM_RE.test(one)) return { at, count: 1, items: [one] };
    if (line !== `${lead}:`) continue;
    const rest = lines.slice(at + 2), end = rest.findIndex((each) => !LINK_ITEM_RE.test(each)), items = end < 0 ? rest : rest.slice(0, end);
    return { at, count: 2 + items.length, items };
  }
  return null;
}

/** The lead blocks a body already holds (an update keeps the live page's), taken out of `lines` as their list items. */
function liftLead(lines: string[], lead: string): string[] {
  const items: string[] = [];
  for (let block = leadBlock(lines, lead); block !== null; block = leadBlock(lines, lead)) {
    items.push(...block.items);
    lines.splice(block.at, block.count);
  }
  return items;
}

const listItem = (page: { url: string; label: string }): string => `- [${safeLabel(page.label)}](${safeHref(page.url)})`;

/** A body with one more page at the end of the list it has under `lead`, every other line as it was, and the line added;
 *  `null` where it has no list or the list is full. */
export function withListed(markdown: string, lead: string, page: { url: string; label: string }): { markdown: string; added: string } | null {
  const lines = markdown.split("\n"), block = leadBlock(lines, lead), added = listItem(page);
  if (block === null || block.items.length === 0 || block.items.length >= CROSS_LINKS.LISTED_MAX) return null;
  if (block.count === 1) lines.splice(block.at, 1, `${lead}:`, "", ...block.items, added);
  else lines.splice(block.at + block.count, 0, added);
  return { markdown: lines.join("\n"), added };
}

/** "our Acme alternatives page": a mention of one of the site's own pages, outside a code span or a link. */
const MENTION_RE = /(`[^`]+`|\[[^\]\n]*\]\([^)\s]+\))|(?<![\p{L}\p{N}])(?:our|unsere[nmrs]?)\s+(?:[\p{L}\p{N}'’&-]+\s+){1,5}?(?:page|guide|Seite|Ratgeber)(?![\p{L}\p{N}])/giu;

/** Each line with an unlinked mention of a page linked to it, where every word of the mention names that page;
 *  a heading keeps its words. */
function linkMentions(lines: string[], pages: readonly LinkTarget[], linked: Set<string>): void {
  let inFence = false;
  lines.forEach((line, index) => {
    if (FENCE_RE.test(line)) inFence = !inFence;
    if (inFence || /^[ \t]*#/.test(line)) return;
    lines[index] = line.replace(MENTION_RE, (token: string, kept: string | undefined) => {
      if (kept !== undefined) return token;
      const words = linkWords(token).slice(1, -1);
      const page = pages.find((each) => {
        const key = urlKey(each.url);
        return key !== null && !linked.has(key) && words.length > 0 && words.every((word) => namesTarget(word, each));
      });
      if (page === undefined) return token;
      linked.add(urlKey(page.url)!);
      return `[${token}](${safeHref(page.url)})`;
    });
  });
}

/** An address as a page is told apart: host and path, without its query or fragment — `/scans?sort=az` is `/scans`. */
function pageKey(href: string): string {
  return href.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
}

const anchorKey = (label: string): string => label.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** A list item that is one link and nothing else. */
const LINK_ITEM_RE = /^[ \t]*[-*+][ \t]+\[[^\]\n]*\]\([^)\s]+\)[ \t]*$/;

/** Each link of a body, in order, with whether it repeats one before it. */
function linkRepeats(markdown: string): { line: number; token: string; repeat: boolean }[] {
  const anchors = new Map<string, string>();
  const pages = new Map<string, string>();
  const out: { line: number; token: string; repeat: boolean }[] = [];
  let inFence = false;
  markdown.split("\n").forEach((line, index) => {
    if (FENCE_RE.test(line)) inFence = !inFence;
    if (inFence) return;
    for (const match of line.matchAll(CODE_OR_LINK_RE)) {
      if (match[1] !== undefined) continue;
      const anchor = anchorKey(match[2] ?? "");
      const href = (match[3] ?? "").trim();
      const page = pageKey(href);
      // The same words over another page, or one page under a second address. A link said twice is one link, and a
      // source named by its host or its site's name may name several pages.
      const host = page.split("/")[0]!, cited = anchor === host || host.split(".").includes(anchor);
      const repeat =
        (anchor !== "" && !cited && anchors.has(anchor) && pageKey(anchors.get(anchor)!) !== page) ||
        (pages.has(page) && pages.get(page) !== href);
      if (!anchors.has(anchor)) anchors.set(anchor, href);
      if (!pages.has(page)) pages.set(page, href);
      out.push({ line: index, token: match[0], repeat });
    }
  });
  return out;
}

/** A body with each repeated link gone: a list item that is only that link is dropped, and a link inside a sentence is
 *  unwrapped to its words. The first link of each anchor and each page stands. Nothing is written. */
export function dedupeLinks(markdown: string): string {
  const repeats = linkRepeats(markdown).filter((link) => link.repeat);
  if (repeats.length === 0) return markdown;
  const lines = markdown.split("\n");
  const dropped = new Set<number>();
  for (const link of repeats) {
    const line = lines[link.line]!;
    if (LINK_ITEM_RE.test(line) && line.includes(link.token)) {
      dropped.add(link.line);
      continue;
    }
    const label = /^\[([^\]\n]*)\]/.exec(link.token)?.[1] ?? "";
    lines[link.line] = line.replace(link.token, label);
  }
  return lines.filter((_, index) => !dropped.has(index)).join("\n");
}

/** True where a link's words are the target page's slogan, or that slogan reworded: "one plan — one page a day". */
function rewordsSlogan(label: string, target: LinkTarget): boolean {
  if (target.source !== "site") return false;
  return (target.said ?? []).some((said) => isSlogan(said) && resembles(label, said));
}

/** True where a link's words share one with the page it leads to (its name, headings or address), so no sentence about
 *  something else is pointed at it. */
function namesTarget(label: string, target: LinkTarget): boolean {
  let path = "";
  try {
    path = decodeURIComponent(new URL(target.url).pathname);
  } catch {
    // An address that does not parse names nothing; the label and headings still may.
  }
  const said = target.source === "site" ? (target.said ?? []) : [];
  const named = linkWords([target.label, ...said, path].join(" "));
  return linkWords(label).some((word) => named.some((name) => sameWord(word, name)));
}

/** A label the inline grammar reads back as one link: no brackets, no line break. */
function safeLabel(label: string): string {
  return label.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
}

/** An address every Markdown parser reads back whole: CommonMark allows only balanced parentheses in a destination and
 *  ends one at a space, so both parentheses and whitespace are encoded. */
export function safeHref(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
}
