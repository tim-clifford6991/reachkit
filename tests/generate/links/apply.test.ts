// tests/generate/links/apply.test.ts — SPEC §7 (2026-09-12): a finished
// body links the chosen pages of the customer's site, and none it guessed,
// in Markdown the one renderer reads back as those links.
import "../env";
import { describe, expect, it } from "vitest";
import { applyLinks } from "../../../src/lib/generate/links/apply";
import type { LinkTarget } from "../../../src/lib/generate/links/select";
import { copy } from "../../../src/lib/presentation/copy";
import { renderMarkdownHtml } from "../../../src/lib/publish/render/markdown";
import { linkPlan } from "@/lib/generate/link-plan";
import type { OwnLivePage } from "@/lib/opportunities/refresh";

const PRICING: LinkTarget = { source: "site", purpose: "pricing", url: "https://example.com/pricing", label: "Plans" };
const ABOUT: LinkTarget = { source: "site", purpose: "about", url: "https://example.com/about", label: "Who we are" };
const EARLIER: LinkTarget = { source: "cluster", url: "https://content.example.com/first-page", label: "The first page" };
const GROUNDED = "https://example.com/docs/seats";

function apply(markdown: string, targets: LinkTarget[] = [PRICING, ABOUT, EARLIER]): string {
  return applyLinks(markdown, { domain: "example.com", targets, groundedUrl: GROUNDED });
}

function hrefs(markdown: string): string[] {
  return [...renderMarkdownHtml(markdown, copy).matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? "");
}

describe("every chosen page is linked", () => {
  it("keeps the links the model wrote and appends the ones it did not, each once", () => {
    const out = apply("Read [our plans](https://example.com/pricing/) first.\n\nThen decide.");
    expect(hrefs(out).sort()).toEqual(
      ["https://example.com/pricing", "https://example.com/about", "https://content.example.com/first-page"].sort()
    );
    expect(out).toContain("[our plans](https://example.com/pricing)");
    expect(out).toContain("- [Who we are](https://example.com/about)");
    expect(out).toContain("- [The first page](https://content.example.com/first-page)");
  });

  it("appends nothing where the body already links every chosen page", () => {
    const body = "See [plans](https://example.com/pricing), [who we are](https://example.com/about) and [the first page](https://content.example.com/first-page).";
    expect(apply(body)).toBe(body);
  });

  it("with no chosen pages, a body with no site links is returned as it was", () => {
    expect(apply("Just text.", [])).toBe("Just text.");
  });

  it("an update that kept the live page's lead lists its links and the new one under one lead", () => {
    const page = (slug: string): LinkTarget => ({ source: "cluster", url: `https://content.example.com/${slug}`, label: `Page ${slug}` });
    const lay = (body: string, targets: LinkTarget[]) => applyLinks(body, { domain: "example.com", targets, appendUnder: "Own", appendLead: "See also" });
    const item = (slug: string) => `- [Page ${slug}](https://content.example.com/${slug})`;
    expect(lay(`## Own\n\nText.\n\nSee also: ${item("a").slice(2)}\n\n## Next`, [page("a"), page("b")])).toBe(`## Own\n\nText.\n\nSee also:\n\n${item("a")}\n${item("b")}\n\n## Next`);
    expect(lay(`## Own\n\nText.\n\nSee also:\n\n${item("a")}\n${item("b")}`, [page("a"), page("b"), page("c")])).toBe(`## Own\n\nText.\n\nSee also:\n\n${item("a")}\n${item("b")}\n${item("c")}\n`);
  });
});

describe("no link known to lead nowhere is written", () => {
  it("unwraps a guessed address on the customer's domain to its words", () => {
    const out = apply("See [the careers page](https://example.com/careers).", []);
    expect(out).toBe("See the careers page.");
    expect(hrefs(out)).toEqual([]);
  });

  it("unwraps a guessed site-relative path, and rewrites a chosen one absolute", () => {
    const out = apply("See [pricing](/pricing) and [the team](/team).", [PRICING]);
    expect(out).toBe("See [pricing](https://example.com/pricing) and the team.");
  });

  it("a site with no pricing page publishes with no pricing link, whatever the model wrote", () => {
    const out = apply("Compare [our pricing](https://example.com/pricing).", [ABOUT]);
    expect(hrefs(out)).toEqual(["https://example.com/about"]);
    expect(out).not.toContain("pricing)");
  });

  it("leaves the grounded source, other sites' pages and code spans alone", () => {
    const body = [
      "Per [the seat docs](https://example.com/docs/seats), and [a rival](https://rival.example/pricing).",
      "Type `[x](https://example.com/nope)` to link.",
      "```",
      "[y](https://example.com/nope)",
      "```",
    ].join("\n");
    expect(apply(body, [])).toBe(body);
  });
});

describe("the one serialiser reads the links back", () => {
  it("a label with brackets and an address with a parenthesis still render as one link", () => {
    const odd: LinkTarget = {
      source: "site",
      purpose: "product",
      url: "https://example.com/products/widget_(v2)",
      label: "Widget [v2]",
    };
    const out = apply("Body.", [odd]);
    // Issue 929: the parser is CommonMark, whose rule for an unwrapped
    // destination is that parentheses must be **balanced** — so both are
    // percent-encoded at the minting side and the address that lands has
    // none. It resolves to the same URL and every Markdown parser reads it
    // back the same way.
    expect(renderMarkdownHtml(out, copy)).toContain(
      '<a href="https://example.com/products/widget_%28v2%29">Widget v2</a>'
    );
  });
});

describe("a link inside a word is that word, not a link", () => {
  it.each([
    ["For a B[2](/pricing)B SaaS", "For a B2B SaaS"],
    // Off the site, where a link's address is otherwise kept.
    ["Rival[Co](https://rival.example/about) sells it", "RivalCo sells it"],
    ["the [plan](https://rival.example/pricing)s compared", "the plans compared"],
  ])("%s → %s", (body, plain) => {
    expect(apply(body, [])).toBe(plain);
  });

  it("a link with a space or punctuation either side stands", () => {
    expect(apply("See [their plans](https://rival.example/pricing), then decide.", [])).toBe(
      "See [their plans](https://rival.example/pricing), then decide."
    );
  });
});

describe("a page gains a listed link only where its own See also list has room", () => {
  const at = (slug: string) => `https://content.example.com/${slug}`;
  const list = (count: number) => (count === 0 ? "" : `\n\nSee also:\n\n${Array.from({ length: count }, (_, i) => `- [Elsewhere ${i}](https://example.com/${i})`).join("\n")}`);
  const page = (slug: string, listed: number, held: OwnLivePage["held"] = null) =>
    ({ url: at(slug), publishedAt: new Date("2026-12-01"), title: `Boiler ${slug}`, markdown: `## Boilers\n\nA boiler heats radiators and water.${list(listed)}`, held, row: { targetQuery: `boiler ${slug}`, evidence: {} } }) as unknown as OwnLivePage;
  const sources = (pages: OwnLivePage[]) => linkPlan(pages, { at: new Date("2026-12-27"), language: "en", busy: new Map(), tried: new Set() }).map((each) => each.targetRef);

  it("a page with a full list or none is never chosen, and its place in the run goes to no one", () => {
    expect(sources([page("costs", 5), page("repairs", 0)])).toEqual([]);
    expect(sources([page("costs", 5), page("repairs", 0), page("service", 4)])).toEqual([at("service")]);
  });
});
