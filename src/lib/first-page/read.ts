// Reads the site at 0¢: the product's own crawl, each page's prose as the text store keeps it, and what the site says of itself.
import { FIRST_PAGE, REPEATED_ON_PAGES, REPEATED_ON_SHARE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { safeFetch } from "@/lib/egress/safe-fetch";
import { urlKey } from "@/lib/generate/links/select";
import { resolveLocale, type Locale, type LocaleReading } from "@/lib/locale/locales";
import { languageLeaning, readLocaleSignals, writtenLanguage } from "@/lib/locale/read";
import { OWN_FETCH_OPTS, OWN_FETCH_SOURCE } from "@/lib/measure/own-fetch";
import { textRowOf } from "@/lib/measure/text-store";
import { openSite } from "@/lib/site-address";
import { crawlSite } from "@/lib/site-profile/crawl";
import { isEmptyShell, readRenderedPages } from "@/lib/site-profile/knowledge/rendered";
import { brandName, publishedNames } from "@/lib/site-profile/site-name";

export interface ReadPage {
  url: string;
  title: string;
  h1: string;
  text: string;
  readAt: string;
}

/** What is known of the business before a model is asked. Plain JSON, kept for a retry. */
export interface SiteRead {
  domain: string;
  name: string | null;
  /** Where its customers are, and the language its text is in: not always one of that country's. */
  locale: Locale;
  /** The country was read, not assumed. */
  countryRead: boolean;
  pages: ReadPage[];
  /** Words of the site's own demos and examples, which are no fact. */
  examples: string[];
  /** The visitor's own words stand in for the site. */
  told?: true;
  /** Where the website opened, where that is not the address asked and no page of it is stored. */
  openedAt?: string;
  /** What each page of their website is about, where it was read and left no question open. */
  has?: AboutPage[];
}

export interface AboutPage {
  url: string;
  title: string;
  h1: string;
  opens: string;
}

export const aboutPages = (site: SiteRead): AboutPage[] => site.pages.map((page) => ({ url: page.url, title: page.title, h1: page.h1, opens: page.text.slice(0, 300) }));

/** `chars` shared over texts of these lengths: a short one is whole, and what it leaves goes to the longer ones. */
export function sharesOf(lengths: readonly number[], chars: number): number[] {
  const out = lengths.map(() => 0);
  let left = chars;
  const open = lengths.map((length, i) => ({ length, i })).sort((a, b) => a.length - b.length);
  open.forEach(({ length, i }, done) => {
    out[i] = Math.min(length, Math.floor(left / (open.length - done)));
    left -= out[i]!;
  });
  return out;
}

/** The part of a text that fits, cut at a line: its beginning and its end, or with `around` its beginning and the lines about
 *  each of those passages. */
export function partOf(text: string, chars: number, around: readonly string[] = []): string {
  if (text.length <= chars) return text;
  const lines = text.split("\n");
  const starts: number[] = [];
  lines.reduce((at, line) => (starts.push(at), at + line.length + 1), 0);
  const lineAt = (at: number) => starts.filter((start) => start <= at).length - 1;
  const held = around.map((words) => text.indexOf(words)).filter((at) => at >= 0).map(lineAt);
  const centres = [...new Set([0, ...(held.length === 0 ? [lines.length - 1] : held)])];
  const kept = new Set<number>();
  let left = chars;
  for (let reach = 0; reach < lines.length; reach++) {
    for (const line of centres.flatMap((centre) => [centre - reach, centre + reach])) {
      const length = (lines[line]?.length ?? Infinity) + 1;
      if (kept.has(line) || length > left) continue;
      kept.add(line);
      left -= length;
    }
  }
  // One line longer than the room: the part of it the passage is in.
  if (kept.size === 0) return text.slice(0, chars);
  return lines.filter((_, i) => kept.has(i)).join("\n");
}

/** Lines most pages carry (a banner, a call to act) are kept on the first page that has them. */
function withoutRepeats(pages: readonly ReadPage[]): ReadPage[] {
  const on = new Map<string, number>();
  for (const page of pages) for (const line of new Set(page.text.split("\n"))) on.set(line, (on.get(line) ?? 0) + 1);
  const chrome = (line: string) => line.trim() !== "" && on.get(line)! >= REPEATED_ON_PAGES && on.get(line)! > pages.length * REPEATED_ON_SHARE;
  const seen = new Set<string>();
  return pages.map((page) => ({
    ...page,
    text: page.text.split("\n").filter((line) => !chrome(line) || (!seen.has(line) && seen.add(line))).join("\n"),
  }));
}

/** The visitor waits, and the page is written from their own words whether or not the site opens: the whole of that look, robots.txt too. */
const ADDRESS_MS = 3_000;

/** The pages as one call can read them and a retry can keep them. */
export function fitted(pages: readonly ReadPage[], chars: number = FIRST_PAGE.chars): ReadPage[] {
  const said = withoutRepeats(pages).filter((page) => page.text.trim() !== "");
  const shares = sharesOf(said.map((page) => page.text.length), chars);
  return said.map((page, i) => ({ ...page, text: partOf(page.text, shares[i]!) }));
}

/** The site's country and the language its page is written in, or `null` where that is none of ours. */
function localeToWrite(pages: readonly { text: string }[], signals: LocaleReading): Locale | null {
  const language = writtenLanguage(pages.map((page) => page.text).join("\n"), signals);
  return language === null ? null : { country: resolveLocale({ country: signals.country, language }).locale.country, language };
}

/** What the visitor says of their own business, in place of a site that could not be read, or that `read` left no question open on. Its
 *  address is where it opens, if it does. */
export async function toldSite(domain: string, sentence: string, at: Date, read?: SiteRead): Promise<SiteRead | "other_language"> {
  const text = sentence.replace(/\s+/g, " ").trim().slice(0, FIRST_PAGE.sentenceChars);
  const pagesAt = (url: string) => [{ url, title: "", h1: "", text, readAt: at.toISOString() }];
  const home = `https://${domain}/`;
  // We asked for English or German, so the few words of an answer say which before its address does.
  const signals = { ...readLocaleSignals({ domain, html: null }), language: languageLeaning(text) }, locale = localeToWrite([{ text }], signals);
  if (locale === null) return "other_language";
  // Where a read website opens is known from its pages.
  if (read !== undefined) return { domain, name: read.name, locale: read.locale, countryRead: read.countryRead, pages: pagesAt(new URL("/", read.pages[0]?.url ?? home).href), examples: [], told: true, has: aboutPages(read) };
  const opts = { ...OWN_FETCH_OPTS, timeoutMs: ADDRESS_MS, signal: AbortSignal.timeout(ADDRESS_MS) };
  const { openedAt } = await openSite(home, (url) => safeFetch(url, opts));
  return { domain, name: null, locale, countryRead: signals.country !== null, pages: pagesAt(openedAt ?? home), examples: [], told: true, ...(openedAt === undefined ? {} : { openedAt }) };
}

/** The site's pages, or `null` where none of them could be read. `onPages` hears the count as each page arrives.
 *  Drawing a site as a browser does costs money, so it is done only where the caller may spend. */
export async function readSite(c: CostContext, domain: string, a: { onPages: (read: number) => void; mayRender: boolean }): Promise<SiteRead | "needs_rendering" | "other_language" | null> {
  const home = `https://${domain}/`;
  const rows = new Map<string, ReturnType<typeof textRowOf>>();
  const hear = (payload: unknown): void => {
    const row = textRowOf(OWN_FETCH_SOURCE, payload);
    if (row.document) a.onPages(rows.set(urlKey(row.url) ?? row.url, row).size);
  };
  const listening: CostContext = {
    ...c,
    async recordFetch(call) {
      const own = call.source === OWN_FETCH_SOURCE;
      // Heard as it is read, so a page whose row could not be written is heard too.
      const got = await c.recordFetch({ ...call, run: async (more) => { const page = await call.run(more); if (own) hear(page); return page; } });
      if (own && !("skipped" in got) && !got.fresh) hear(got.payload);
      return got;
    },
  };
  const crawl = await crawlSite(listening, { domain, homeUrl: home, homeHtml: null, maxPages: FIRST_PAGE.pages });
  if (crawl.pages.length === 0 || crawl.pages[0]!.unread === "bot_protection") return null;

  let pages = crawl.pages.flatMap((page) => {
    const row = rows.get(urlKey(page.url) ?? page.url);
    return row === undefined ? [] : [{ url: page.url, title: page.title, h1: page.h1, text: row.text, readAt: row.read_at, examples: row.examples }];
  });
  // A site drawn by JavaScript is read as a browser draws it, as a paid scan reads it.
  if (isEmptyShell(pages)) {
    if (!a.mayRender) return "needs_rendering";
    const readAt = new Date().toISOString();
    const drawn = await readRenderedPages(c, { domain, pages });
    pages = drawn.map((page) => ({ url: page.url, title: "", h1: "", text: page.text, readAt, examples: [...(page.examples ?? [])] }));
  }
  const kept = fitted(pages);
  if (kept.length === 0) return null;
  const signals = readLocaleSignals({ domain, html: crawl.homeHtml }), locale = localeToWrite(kept, signals);
  if (locale === null) return "other_language";
  return {
    domain,
    name: brandName([...publishedNames(crawl.homeHtml ?? ""), crawl.pages[0]!.title], domain),
    locale,
    countryRead: signals.country !== null,
    pages: kept.map(({ url, title, h1, text, readAt }) => ({ url, title, h1, text, readAt })),
    examples: pages.flatMap((page) => page.examples),
  };
}
