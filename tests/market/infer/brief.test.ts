// SPEC §2 One brief of the business: what the site says is kept with its passage, what it does not say is marked assumed and never reaches a page,
// and a thinner read loses nothing.
import "../../generate/env";
import { describe, expect, it } from "vitest";
import { briefHash, checkedBrief, notThinner, type BriefAnswer } from "@/lib/market/infer/brief";
import { parseStoredMarket } from "@/lib/market/infer/stored";
import { writingMarket } from "@/lib/generate/voice/market";

const AT = new Date("2027-01-04T06:00:00.000Z"), LAST = "2026-12-28T06:00:00.000Z";
const HOME = { url: "https://cafe.example/", title: "Café Nord", text: "Café Nord roasts its own coffee in Leeds. We cater for offices across the city. Breakfast is served until noon." };
const MENU = { url: "https://cafe.example/menu", title: "Menu", text: "Sourdough toast. Filter coffee. Gluten-free cakes baked every morning." };
const EVIDENCE = { domain: "cafe.example", siteName: "Café Nord", headline: null, measuredUnder: null, pages: [HOME, MENU], answers: [], ownSearches: [], topTens: [] };

const ANSWER: BriefAnswer = {
  name: "Café Nord", category: "coffee shop", categoryReason: "It sells coffee.", synonyms: ["cafe"], offeringType: "café", kind: "hospitality", reach: "local", servesCity: "", servesRegion: "",
  buyer: { text: "Office managers who order catering", quote: "We cater for offices across the city" },
  job: { text: "Feed a team without cooking", quote: "We feed hungry teams" },
  audienceTerms: ["offices"], offerings: [{ name: "Catering", category: "office catering", weight: 0 }], products: ["Filter coffee", "Afternoon tea"],
  claims: ["Gluten-free cakes baked every morning", "The best coffee in Yorkshire"], differences: [{ text: "Roasts its own coffee", quote: "roasts its own coffee" }, { text: "Open all night", quote: "open all night" }],
  namedRivals: [], brandTokens: ["Café Nord"], vocabulary: ["coffee"], notOurMarket: ["coffee wholesale"], watch: [], terms: [], needs: [],
  industry: [{ name: "Food Standards Agency", domain: "food.gov.uk", sets: "allergen rules" }, { name: "Somebody", domain: "", sets: "something" }],
  voice: { text: "Warm and plain.", tone: "warm", person: "we", vocabulary: [] },
};
const check = (answer: Partial<BriefAnswer> = {}, pages = [HOME, MENU], held?: NonNullable<ReturnType<typeof checkedBrief>>["brief"]) =>
  checkedBrief({ ...ANSWER, ...answer }, { evidence: { ...EVIDENCE, pages }, from: { pages, hash: briefHash(pages, {}) }, held, named: null, language: "en", at: AT })!;

/** No page was asked again. */
const NONE = { again: new Map<string, string | null>(), failed: false };

describe("the brief is held to the site's own pages", () => {
  it("keeps what a page says with its passage and source, marks a product or job none says, and drops a claim or difference none says", () => {
    const read = check();
    expect([read.products, read.claims, read.market.differentiators, read.market.assumed]).toEqual([["Filter coffee"], ["Gluten-free cakes baked every morning"], ["Roasts its own coffee"], ["job"]]);
    expect(read.brief.lines).toContainEqual({ about: "claim", text: "Gluten-free cakes baked every morning", at: AT.toISOString(), quote: "Gluten-free cakes baked every morning", source: MENU.url });
    expect(read.brief.lines.filter((line) => line.assumed).map((line) => line.text)).toEqual(["Feed a team without cooking", "Afternoon tea"]);
    expect(read.brief.lines.every((line) => line.assumed === true || (line.quote !== undefined && line.source !== undefined))).toBe(true);
    expect(read.brief.industry).toEqual([{ name: "Food Standards Agency", domain: "food.gov.uk", sets: "allergen rules" }]);
  });

  it("an assumed line steers no page, and is stored as assumed", () => {
    const { brief, market } = check();
    const stored = parseStoredMarket(JSON.parse(JSON.stringify({ current: { ...market, rivals: [] }, brief })));
    expect(stored.brief).toEqual(brief);
    const written = (founderJob: string | null) => writingMarket({ site: { category: "coffee shop", competitors: [], stored }, reportCategory: "", founderJob }).market;
    expect(written(null)).toMatchObject({ buyer: ANSWER.buyer.text, job: null });
    expect(written("Feeds offices")).toMatchObject({ job: "Feeds offices" });
  });

  it("a line read before keeps its first day, so the new ones are what changed", () => {
    const held = { ...check().brief, lines: check().brief.lines.map((line) => ({ ...line, at: LAST })) };
    const next = check({ products: ["Filter coffee", "Sourdough toast"] }, undefined, held).brief.lines;
    expect(next.filter((line) => line.at === AT.toISOString()).map((line) => line.text)).toEqual(["Sourdough toast"]);
  });

  it("a read that reached fewer pages keeps what the pages it missed said; one as wide drops it", () => {
    const held = check().brief, gone = { products: [], claims: [] };
    const thin = notThinner(check(gone, [HOME], held), held, [HOME], NONE);
    expect(thin).toMatchObject({ products: ["Filter coffee"], claims: ["Gluten-free cakes baked every morning"] });
    // A second read as thin, whose answer says even less, loses no more than the first.
    const less = { ...gone, offerings: [], industry: [], differences: [] };
    const held2 = { ...held, lines: [...held.lines, { about: "difference" as const, text: "Bakes without gluten", at: LAST, quote: "Gluten-free cakes", source: MENU.url }] };
    const first = notThinner(check(less, [HOME], held2), held2, [HOME], NONE), second = notThinner(check(less, [HOME], first.brief), first.brief, [HOME], NONE);
    expect(second).toMatchObject({ products: ["Filter coffee"], claims: ["Gluten-free cakes baked every morning"], market: { differentiators: ["Bakes without gluten"] }, brief: { pages: 2, industry: held.industry } });
    expect(second.brief.profile.offerings?.map((line) => line.category)).toEqual(["coffee shop", "office catering"]);
    // A product the thin read could only assume keeps the page that said it.
    expect(notThinner(check({ claims: [] }, [HOME], held), held, [HOME], NONE).products).toEqual(["Filter coffee"]);
    expect(notThinner(check(gone, [HOME, MENU], held), held, [HOME, MENU], NONE)).toMatchObject({ products: [], claims: [] });
  });

  it("a page deleted for good, or sent to another, takes its lines with it, and the smaller site is the whole of it", () => {
    const held = check().brief, less = { products: [], claims: [], offerings: [], industry: [] }, read = check(less, [HOME], held);
    const now = (text: string | null, failed = false) => notThinner(read, held, [HOME], { again: new Map([[MENU.url, text]]), failed });
    for (const text of ["", HOME.text]) expect([now(text).products, now(text).claims, now(text).brief.pages]).toEqual([[], [], 1]);
    for (const text of [MENU.text, null]) expect(now(text)).toMatchObject({ products: ["Filter coffee"], claims: ["Gluten-free cakes baked every morning"], brief: { pages: 2 } });
    // Where another page failed to load, the site may be as wide as it was.
    expect(now("", true)).toMatchObject({ products: [], claims: [], brief: { pages: 2, industry: held.industry } });
  });

  it("the same pages and answers are not read twice, in any order", () => {
    expect(briefHash([MENU, HOME], {})).toBe(briefHash([HOME, MENU], {}));
    expect(briefHash([HOME, MENU], { job: "Feeds offices" })).not.toBe(briefHash([HOME, MENU], {}));
  });
});
