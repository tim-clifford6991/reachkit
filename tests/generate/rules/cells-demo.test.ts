// tests/generate/rules/cells-demo.test.ts — SPEC §7 (D41 stage 4): no
// demo or navigation text (issue 1249).
import "../env";
import { describe, expect, it } from "vitest";
import { checkDemoText, demoStatements } from "../../../src/lib/generate/rules/demo";

describe("demo text, held by do_not_claim", () => {
  const phrases = ["Demo data · An example business", "Pricing", "Sign in"];

  it("a sentence that is one of the site's demo phrases, whole, stops the page", () => {
    const markdown = "The dashboard shows the week.\n\nDemo data: an example business.";
    expect(checkDemoText({ markdown, phrases })).toEqual({
      rule: "do_not_claim",
      detail: { rule: "do_not_claim", matchedEntry: "Demo data: an example business.", source: "demo" },
    });
  });

  it("a site's example question passes as title and heading; a statement beside it, or a question the customer switched off, stops the page", () => {
    const asked = "Why Is My Website Not Showing up on Google?", held = demoStatements([...phrases, asked]);
    expect(checkDemoText({ markdown: `${asked}\n\n## ${asked}`, phrases: held })).toBeNull();
    expect(checkDemoText({ markdown: `${asked}\n\nDemo data · An example business`, phrases: held })).not.toBeNull();
    expect(checkDemoText({ markdown: asked, phrases: [...held, asked] })).not.toBeNull();
  });

  it("prose that only uses a menu's words passes, and so does a site with no phrases", () => {
    const markdown = "Pricing is on the plans page. Sign in to see the demo data for an example business like yours.";
    expect(checkDemoText({ markdown, phrases })).toBeNull();
    expect(checkDemoText({ markdown: "Demo data: an example business.", phrases: undefined })).toBeNull();
  });
});
