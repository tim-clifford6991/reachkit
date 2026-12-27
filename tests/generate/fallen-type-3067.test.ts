// A how-to query on a vendor results page falls to a Q&A, never documentation, and keeps its outside sources.
import "./env";
import { expect, it } from "vitest";
import { checkRequiredBlocks } from "../../src/lib/generate/rules/blocks";
import { meetsStandard, missingFrom, ownTypeOf, partsOf, researchedAs, typeTheResearchFills, type ResearchRead } from "../../src/lib/generate/standard";
import { sourcesNeed, TEMPLATES } from "../../src/lib/generate/templates";
import { opportunity, pack } from "./fixtures";

const row = opportunity({ type: "keyword_page", targetQuery: "how to check if a chatbot names my shop" });
const vendors = ["one", "two", "three", "four", "five"].map((name) => ({ domain: `${name}.example`, url: `https://${name}.example/` }));
const read: ResearchRead = { R: 3, Q: 8, F: 1, stepPages: 0, asked: 0, urls: [], top: vendors, facts: 6 };

it("keeps the how-to's sources need on the Q&A it falls to", () => {
  const type = typeTheResearchFills(row, read)!, own = ownTypeOf(row, read)!;
  expect([type, own]).toEqual(["qa", "how_to"]);
  const fallen = pack({ type, own, claims: [], questions: [] });
  expect(researchedAs(type, own)).toBe("qa");
  expect(sourcesNeed(type, own)).toBe(Math.max(sourcesNeed("qa"), sourcesNeed("how_to")));
  const missing = missingFrom(fallen);
  expect(missing).toContain("outside_sources");
  expect(meetsStandard({ pack: { ...fallen, missing } }).met).toBe(false);
});

// A page over its ceiling is warned of, never marked short of words; one under its floor still is.
const at = (words: number) => checkRequiredBlocks({ markdown: `# H1\n\n${"word ".repeat(words)}`, title: "T", blocks: { template: TEMPLATES.listicle, sections: [], length: { floor: 10, target: 15, ceiling: 20 }, faq: [], domain: "shop.example" } })!;

it("marks a page over its ceiling not short of words and keeps one under its floor short", () => {
  expect([partsOf(at(40)).includes("words"), partsOf(at(3)).includes("words")]).toEqual([false, true]);
});
