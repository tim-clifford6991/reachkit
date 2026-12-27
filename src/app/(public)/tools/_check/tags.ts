// The one function of the on-page check and the Google search preview: the tags of the page as served.
import { type HTMLElement } from "node-html-parser";
import { parseMarkup } from "@/lib/markup";
import { parseOnPage } from "@/lib/measure/parse";
import { readPageFacts } from "@/lib/site-issues";
import type { SiteRead } from "./read";
import type { Answer } from "./ToolPage";

/** The tags a search engine and a share card read off one page. */
export interface PageTags {
  readonly url: string;
  readonly title: string;
  readonly description: string;
  readonly h1: readonly string[];
  readonly canonical: string;
  readonly noindex: boolean;
  readonly schemaTypes: readonly string[];
  /** `og:*` and `twitter:*` properties, by their lowercased name. */
  readonly share: Readonly<Record<string, string>>;
  readonly phoneViewport: boolean;
  readonly images: number;
  readonly imagesWithoutAlt: number;
  readonly lang: string;
}

function text(node: HTMLElement | null): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function attr(node: HTMLElement | null, name: string): string {
  return (node?.getAttribute(name) ?? "").replace(/\s+/g, " ").trim();
}

/** Every tag the two tools report on, read off the document as served; `null` where it was not read. */
export function pageTags(url: string, html: string, headers: Readonly<Record<string, string>> = {}): PageTags | null {
  const root = parseMarkup(html);
  const onPage = parseOnPage({ url, html });
  const facts = readPageFacts(url, html, headers["x-robots-tag"]);
  if (root === null || onPage === null || facts === null) return null;

  const share: Record<string, string> = {};
  for (const meta of root.querySelectorAll("meta")) {
    const name = (meta.getAttribute("property") ?? meta.getAttribute("name") ?? "").trim().toLowerCase();
    if ((name.startsWith("og:") || name.startsWith("twitter:")) && !(name in share)) {
      share[name] = attr(meta, "content");
    }
  }

  const images = root.querySelectorAll("img");

  return {
    url,
    title: text(root.querySelector("title")),
    description: facts.metaDescription,
    h1: root.querySelectorAll("h1").map((h) => text(h)),
    canonical: attr(root.querySelector('link[rel="canonical"]'), "href"),
    noindex: facts.noindex,
    schemaTypes: onPage.schemaTypes,
    share,
    phoneViewport: facts.phoneViewport,
    images: images.length,
    imagesWithoutAlt: images.filter((img) => img.getAttribute("alt") === undefined).length,
    lang: attr(root.querySelector("html"), "lang"),
  };
}

/** Both tools' answer; a page with no document in it, or one not read, has none. */
export function tagsOf(site: SiteRead): Answer<PageTags> | null {
  const found = site.ok ? pageTags(site.url, site.html, site.headers) : null;
  return found === null ? null : { found, next: "tools.next.checked" };
}
