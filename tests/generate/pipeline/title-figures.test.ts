// SPEC §7 title specific: an informational page's title carries the page's own
// evidence, never the business's promise; the offering page still may. No model.
import "../env";
import { describe, expect, it } from "vitest";
import { layoutPage } from "../../../src/lib/generate/pipeline/compose";
import { titleRuleFor } from "../../../src/lib/generate/pipeline/title";
import type { ContextPack } from "../../../src/lib/generate/pipeline/pack";
import { titleFaults } from "../../../src/lib/generate/rules/title";
import { TEMPLATES } from "../../../src/lib/generate/templates";
import { pack, pageParts } from "../fixtures";
import stored from "../fixtures/dogfood-promise-titles-2026-10.json";
import type { WrittenType } from "../../../src/lib/opportunities/content-type";

const PROMISE = /7 pages a week/;
const draft = (type: string) => stored.drafts.find((row) => row.pack.type === type)!;
const ruleOf = (row: (typeof stored.drafts)[number], type?: WrittenType) =>
  titleRuleFor({ ...(row.pack as unknown as ContextPack), ...(type === undefined ? {} : { type }) }, row);

describe("the stored dogfood drafts that chose a promise title", () => {
  it.each(stored.drafts.map((row) => [row.pack.type, row] as const))("on the %s page, what the title may hold carries no promise", (_, row) => {
    expect(ruleOf(row).holds).not.toMatch(PROMISE);
  });

  it("on the Q&A page, a title whose figure is the promise has no specific, though a rival claims 7 engines", () => {
    const row = draft("qa");
    expect(titleFaults(row.title, ruleOf(row))).toContain("specific");
    expect(row.pack.claims.map((claim) => claim.passage)).toContain("Tracks all 7 major AI search engines.");
    for (const title of ["AI search visibility tool: up to 7 pages a week", "Ai search tracking app: up to 7 pages a week live"]) {
      expect(titleFaults(title, ruleOf(row))).toContain("specific");
    }
  });

  it("the same pack as an offering page still holds the promise as its figure", () => {
    const row = draft("documentation");
    expect(ruleOf(row, "offering").holds).toMatch(PROMISE);
    expect(titleFaults(row.title, ruleOf(row, "offering"))).not.toContain("specific");
  });
});

// A local business: its promise is a figure too.
const PROMISE_24 = "Our plumbers answer 24/7 and reach you in 2 hours.";
const plumber = (type: WrittenType) =>
  pack({ type, facts: [{ ...pack().facts[0]!, passage: PROMISE_24 }], profile: { job: null, products: [], audience: [], promises: [PROMISE_24], vocabulary: [] } });

it("a plumber's promise is no specific of a Q&A page's title", () => {
  expect(titleFaults("Boiler noises: why they happen, fixed 24/7 in 2 hours", titleRuleFor(plumber("qa"), { description: "" }))).toContain("specific");
});

it("a title's figure the writer left out of the body is added as its claim, word for word and linked", () => {
  const adobe = { passage: "Traffic from generative AI sources to U.S. retail sites rose 693% during the 2025 holiday season.", url: "https://business.adobe.com/blog/holiday-2025" };
  const title = "Why doesn't ChatGPT recommend my business: AI traffic up 693%";
  const laid = layoutPage(pageParts(), TEMPLATES.qa, { title, facts: [], promises: [], names: [], sources: [adobe] });
  expect(laid.body.bodyMarkdown).toContain(`- [${adobe.passage.slice(0, -1)}](${adobe.url}).\n:::`);
});
