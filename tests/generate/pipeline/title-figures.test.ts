// SPEC §7: a planned title's figure stands in the body, as its claim.
import "../env";
import { expect, it } from "vitest";
import { layoutPage } from "../../../src/lib/generate/pipeline/compose";
import { TEMPLATES } from "../../../src/lib/generate/templates";
import { pageParts } from "../fixtures";

it("a title's figure the writer left out of the body is added as its claim, word for word and linked", () => {
  const adobe = { passage: "Traffic from generative AI sources to U.S. retail sites rose 693% during the 2025 holiday season.", url: "https://business.adobe.com/blog/holiday-2025" };
  const title = "Why doesn't ChatGPT recommend my business: AI traffic up 693%";
  const laid = layoutPage(pageParts(), TEMPLATES.qa, { title, facts: [], promises: [], names: [], sources: [adobe] });
  expect(laid.body.bodyMarkdown).toContain(`- [${adobe.passage.slice(0, -1)}](${adobe.url}).\n:::`);
});
