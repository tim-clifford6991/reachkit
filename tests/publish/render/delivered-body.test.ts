// tests/publish/render/delivered-body.test.ts — issue #158: the conversion
// that stands between a draft's Markdown and what a reader meets on the
// customer's own domain, and the two promises it must not break.
//
// The rows here are about the *seam*, not the grammar — the grammar is
// `markdown.test.ts`'s. What this file holds is that the one renderer's
// output is still the body §9's 24-hour check compares against, and that
// nothing a body can carry becomes markup on somebody else's site.
import { describe, expect, it } from "vitest";
import { bodyCoverage } from "@/lib/publish/verify/coverage";
import { MARKDOWN_LINK_SCHEMES } from "@/lib/config/constants";
import { copy } from "@/lib/presentation/copy";
import { markdownWithFaq } from "@/lib/publish/render/faq";
import { renderMarkdownHtml } from "@/lib/publish/render/markdown";

const BODY = [
  "# How to choose a kiln",
  "",
  "A **top-loading** kiln fires to cone 6 in about eight hours, and the",
  "[potters' guild](https://example.com/guild) publishes its own schedule.",
  "",
  "## What to look at first",
  "",
  "- The chamber's inside height",
  "- Whether the elements are replaceable",
  "- The controller, and whether anyone still services it",
  "",
  "> A kiln outlives the studio it was bought for.",
  "",
  "1. Measure the doorway",
  "2. Measure the circuit",
  "",
  "```",
  "cone 6 = 1222C",
  "```",
  "",
  "---",
  "",
  "Ask before you buy. See `firing.md` for the rest.",
].join("\n");

describe("the 24-hour check still reads the same body it compares against", () => {
  it("every word of the draft survives the conversion, so a correctly published page reads as complete", () => {
    // What the destination now receives, read back as a live page would be.
    expect(bodyCoverage(renderMarkdownHtml(BODY, copy), BODY)).toBe(1);
  });

  it("it is not worse than sending the Markdown raw — the conversion adds words to no one's page and loses none", () => {
    expect(bodyCoverage(renderMarkdownHtml(BODY, copy), BODY)).toBeGreaterThanOrEqual(
      bodyCoverage(BODY, BODY)
    );
  });

  it("a page that returned none of its words is still nowhere to hide", () => {
    expect(bodyCoverage("<html><body>This domain is for sale.</body></html>", BODY)).toBeLessThan(
      0.2
    );
  });
});

describe("the sanitisation rule is the escaping, and it is total", () => {
  it("markup in a body is text on the page, never markup", () => {
    const html = renderMarkdownHtml('<script>alert(1)</script> and <img onerror="x">', copy);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("onerror");
  });

  it("an HTML comment in a body cannot smuggle one out", () => {
    expect(renderMarkdownHtml("before <!-- hidden --> after", copy)).not.toContain("<!--");
  });

  it("the elements it can emit are the closed set the serialiser names, and no other", () => {
    const emitted = new Set(
      [...renderMarkdownHtml(BODY, copy).matchAll(/<([a-z][a-z0-9]*)\b/g)].map((m) => m[1])
    );
    expect([...emitted].sort()).toEqual(
      ["a", "blockquote", "code", "em", "h1", "h2", "hr", "li", "ol", "p", "pre", "strong", "ul"].filter(
        (tag) => emitted.has(tag)
      )
    );
    for (const tag of emitted) {
      expect(
        ["a", "blockquote", "code", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "mark", "ol", "p", "pre", "strong", "ul"]
      ).toContain(tag);
    }
  });

  it("the attributes it writes are a closed set of five, and only one takes a value from the body", () => {
    // `href` and `class` were the whole set until issue 929's richer
    // blocks (owner, PR #973). A table scrolls sideways inside its own box
    // and a fence scrolls inside its own, and a box that scrolls has to be
    // reachable from a keyboard — axe's `scrollable-region-focusable`, the
    // serious rule #962 fixed on every other scrolling pane. So the
    // serialiser writes `tabindex`, `role` and `aria-label` on those two
    // boxes.
    //
    // The rule those three have to answer to is not "how many" but **where
    // the value comes from**, and the row below is that: `href` is the one
    // attribute a body has any say in, and its value is scheme-vetted. The
    // other four are the caller's class table or constants the module
    // mints. `tests/hosted/serving/inert.test.tsx` holds the same property
    // from the other end — a body can neither forge nor override them.
    const withTable = `${BODY}\n\n| Plan | Price |\n| --- | ---: |\n| Basic | $85 |`;
    const attributes = new Set(
      [...renderMarkdownHtml(withTable, copy).matchAll(/<[a-z][a-z0-9]*\s+([a-z-]+)=/g)].map((m) => m[1])
    );
    for (const attribute of attributes) {
      expect(["href", "class", "tabindex", "role", "aria-label"]).toContain(attribute);
    }
    // The three new ones are constants, so they are the same bytes every
    // time and never carry a word the body chose.
    const html = renderMarkdownHtml(withTable, copy);
    expect(html).toContain('<div tabindex="0" role="group" aria-label="');
    expect(html).toContain('<pre tabindex="0">');
  });
});

describe("the address policy is an allowlist, and it is the pinned one", () => {
  it.each([...MARKDOWN_LINK_SCHEMES])("a %s address becomes a link", (scheme) => {
    const html = renderMarkdownHtml(`[label](${scheme}example.com/x)`, copy);
    expect(html).toContain(`href="${scheme}example.com/x"`);
  });

  it.each(["javascript:", "data:text/html;base64,", "vbscript:", "file://"])(
    "a %s address is not a link at all — the label renders and nothing becomes clickable",
    (scheme) => {
      const html = renderMarkdownHtml(`[label](${scheme}whatever)`, copy);
      expect(html).not.toContain("href");
      expect(html).not.toContain(scheme);
      expect(html).toContain("label");
    }
  );

  it("a scheme is added by editing the pin, not by editing the renderer", () => {
    expect([...MARKDOWN_LINK_SCHEMES]).toEqual(["http://", "https://", "mailto:", "/"]);
  });
});

describe("the conversion is deterministic", () => {
  it("the same body renders to the same bytes, every time", () => {
    expect(renderMarkdownHtml(BODY, copy)).toBe(renderMarkdownHtml(BODY, copy));
  });

  it("a body carrying no Markdown at all is one paragraph and nothing else", () => {
    expect(renderMarkdownHtml("Just a sentence.", copy)).toBe("<p>Just a sentence.</p>");
  });

  it("an empty body renders to nothing rather than to an empty element", () => {
    expect(renderMarkdownHtml("", copy)).toBe("");
  });
});

describe("a link inside a word renders as the word", () => {
  it("the stored reachkit-vs-aeo-engine body reads 'B2B' live, without its row being edited", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const stored = JSON.parse(readFileSync(path.join(__dirname, "../../generate/live-structure-pages-1507.json"), "utf8")) as {
      pages: { liveUrl: string; markdown: string }[];
    };
    const page = stored.pages.find((each) => each.liveUrl.endsWith("/reachkit-vs-aeo-engine"))!;
    expect(page.markdown).toContain("For a B[2](https://reachkit.app/pricing)B SaaS");

    const html = renderMarkdownHtml(page.markdown, copy);
    expect(html).toContain("For a B2B SaaS");
    expect(html).not.toMatch(/<a [^>]*>2<\/a>/);
    // A link with a space either side still renders as one.
    expect(html).toContain('href="https://aeoengine.ai/pricing"');
  });

  it("any label glued to a letter or digit is unwrapped, at either edge", () => {
    expect(renderMarkdownHtml("Rival[Co](https://rival.example/a) sells it", copy)).toBe("<p>RivalCo sells it</p>");
    expect(renderMarkdownHtml("the [plan](https://rival.example/p)s compared", copy)).toBe("<p>the plans compared</p>");
  });
});

it("the page copied as Markdown carries the buyers' questions above its sources, once each", () => {
  const body = "# Kilns\n\n## Does it fire to cone 6?\n\nYes.\n\n## Sources\n\n- A guild";
  const say = { heading: "Questions Buyers Ask", isSources: (heading: string) => heading === "Sources" };
  const faq = [{ question: "Does it fire to cone 6?", answer: "Yes." }, { question: "How long does it last?", answer: "Ten years." }];
  expect(markdownWithFaq(body, faq, say)).toBe("# Kilns\n\n## Does it fire to cone 6?\n\nYes.\n\n## Questions Buyers Ask\n\n### How long does it last?\n\nTen years.\n\n## Sources\n\n- A guild");
  expect(markdownWithFaq(body, [], say)).toBe(body);
});
