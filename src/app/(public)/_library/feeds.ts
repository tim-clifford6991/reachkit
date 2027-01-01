// The two plain documents the library serves: the teardowns' RSS feed and llms.txt, the summary of
// ReachKit for AI readers. Each is composed from the articles and from copy keys, never typed
// twice.
import { Feed } from "feed";
import { copy } from "@/lib/presentation/copy";
import { priceAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { ANSWERS, COMPARISONS, TEARDOWNS } from ".";
import { HOW_FACTS } from "../_how/facts";
import { TOOLS } from "../tools/_check/tools";

/** The feed, with every link absolute against `origin`; an item's `guid` is its address. */
export function teardownsFeed(origin: string): string {
  const at = (path: string): string => new URL(path, origin).toString();
  const sorted = [...TEARDOWNS].sort((a, b) => b.revised.localeCompare(a.revised) || a.slug.localeCompare(b.slug));
  const feed = new Feed({
    id: at("/teardowns"),
    link: at("/teardowns"),
    title: copy("meta.teardowns.title"),
    description: copy("meta.teardowns.description"),
    language: "en",
    copyright: copy("chrome.wordmark"),
    generator: false,
  });
  for (const t of sorted) {
    feed.addItem({ title: t.title, link: at(`/teardowns/${t.slug}`), description: t.summary, date: new Date(`${t.written}T00:00:00Z`) });
  }
  return feed.rss2();
}

/**
 * llms.txt (llmstxt.org): what ReachKit is and does, in the product's own
 * public sentences, then every page worth reading, each with one line.
 */
export function llmsText(origin: string): string {
  const at = (path: string): string => new URL(path, origin).toString();
  const line = (name: string, path: string, about: string): string => `- [${name}](${at(path)}): ${about}`;
  const start = copy("meta.landing.description", { weekPages: HOW_FACTS.weekPages });
  return [
    `# ${copy("chrome.wordmark")}`,
    "",
    `> ${start}`,
    "",
    copy("about.lead"),
    "",
    copy("pricing.subline", { weekPages: HOW_FACTS.weekPages }),
    "",
    `## ${copy("chrome.footer.product")}`,
    "",
    line(copy("flow.site.button"), "/", start),
    line(copy("chrome.nav.works"), "/how-it-works", copy("meta.how.description")),
    line(copy("chrome.nav.pricing"), "/pricing", copy("meta.pricing.description", { weekPages: HOW_FACTS.weekPages, price: priceAt(now()) })),
    line(copy("chrome.nav.scans"), "/scans", copy("meta.scans.description")),
    line(copy("chrome.nav.about"), "/about", copy("meta.about.description")),
    "",
    `## ${copy("chrome.nav.tools")}`,
    "",
    ...TOOLS.map((t) => line(copy(t.name), t.path, copy(t.line))),
    "",
    `## ${copy("chrome.nav.compare")}`,
    "",
    ...COMPARISONS.map((c) => line(c.title, `/compare/${c.slug}`, c.summary)),
    "",
    `## ${copy("chrome.nav.teardowns")}`,
    "",
    ...TEARDOWNS.map((t) => line(t.title, `/teardowns/${t.slug}`, t.summary)),
    "",
    `## ${copy("answers.faq")}`,
    "",
    ...ANSWERS.map((a) => line(a.title, `/answers/${a.slug}`, a.description)),
    "",
  ].join("\n");
}
