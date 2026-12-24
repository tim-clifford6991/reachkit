// A how-to query on a vendor results page falls to a Q&A, never documentation, and keeps its outside sources.
import "./env";
import { expect, it } from "vitest";
import { builtFromOutside, meetsStandard, missingFrom, ownTypeOf, researchedAs, typeTheResearchFills, type ResearchRead } from "../../src/lib/generate/standard";
import { sourcesNeed } from "../../src/lib/generate/templates";
import { opportunity, pack } from "./fixtures";

const row = opportunity({ type: "keyword_page", targetQuery: "how to check if a chatbot names my shop" });
const vendors = ["one", "two", "three", "four", "five"].map((name) => ({ domain: `${name}.example`, url: `https://${name}.example/` }));
const read: ResearchRead = { R: 3, Q: 8, F: 1, stepPages: 0, asked: 0, urls: [], top: vendors, facts: 6 };

it("keeps the how-to's sources need on the Q&A it falls to", () => {
  const type = typeTheResearchFills(row, read)!, own = ownTypeOf(row, read)!;
  expect([type, own]).toEqual(["qa", "how_to"]);
  const fallen = pack({ type, own, claims: [], questions: [] });
  expect(researchedAs(type, own)).toBe("qa");
  expect(builtFromOutside(type, own)).toBe(true);
  expect(sourcesNeed(type, own)).toBe(Math.max(sourcesNeed("qa"), sourcesNeed("how_to")));
  const missing = missingFrom(fallen);
  expect(missing).toContain("outside_sources");
  expect(meetsStandard({ pack: { ...fallen, missing } }).met).toBe(false);
});
