// The two plain documents the library serves: the teardowns' RSS feed and llms.txt, the summary of
// ReachKit for AI readers. Each is composed from the articles and from copy keys, never typed
// twice.
import { copy } from "@/lib/presentation/copy";
import { priceAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { turned, turnedTo } from "@/lib/free-page/turn";
import { ANSWERS, COMPARISONS, TEARDOWNS } from ".";
import { HOW_FACTS } from "../_how/facts";
import { TOOLS } from "../tools/_check/tools";

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** The feed, with every link absolute against `origin`. */
export function teardownsFeed(origin: string): string {
  const at = (path: string): string => xmlEscape(new URL(path, origin).toString());
  const items = [...TEARDOWNS]
    .sort((a, b) => b.revised.localeCompare(a.revised) || a.slug.localeCompare(b.slug))
    .map(
      (t) =>
        "    <item>\n" +
        `      <title>${xmlEscape(t.title)}</title>\n` +
        `      <link>${at(`/teardowns/${t.slug}`)}</link>\n` +
        `      <guid isPermaLink="true">${at(`/teardowns/${t.slug}`)}</guid>\n` +
        `      <pubDate>${new Date(`${t.written}T00:00:00Z`).toUTCString()}</pubDate>\n` +
        `      <description>${xmlEscape(t.summary)}</description>\n` +
        "    </item>\n"
    )
    .join("");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0">\n' +
    "  <channel>\n" +
    `    <title>${xmlEscape(copy("meta.teardowns.title"))}</title>\n` +
    `    <link>${at("/teardowns")}</link>\n` +
    `    <description>${xmlEscape(copy("meta.teardowns.description"))}</description>\n` +
    "    <language>en</language>\n" +
    items +
    "  </channel>\n" +
    "</rss>\n"
  );
}

/**
 * llms.txt (llmstxt.org): what ReachKit is and does, in the product's own
 * public sentences, then every page worth reading, each with one line.
 */
export function llmsText(origin: string): string {
  const at = (path: string): string => new URL(path, origin).toString();
  const line = (name: string, path: string, about: string): string => `- [${name}](${at(path)}): ${about}`;
  // The landing's Google description offers the free scan, which a reader sent here could no longer start.
  const start = turnedTo(copy("meta.landing.description", { weekPages: HOW_FACTS.weekPages }), `${copy("flow.site.lead")} ${copy("flow.site.under")}`);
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
    line(turned("landing.submit.label"), "/", start),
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
