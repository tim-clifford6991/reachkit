// SPEC §7 *Two pools of facts*: in production a list of alternatives cited 24 of 24 claims off the rivals' own pages, 0 independent.
import { describe, expect, it } from "vitest";
import { languagePack } from "../../../src/lib/locale/language";
import { toOriginals } from "../../../src/lib/generate/pipeline/original";
import type { MarketFact } from "../../../src/lib/generate/pipeline/research";
import { byOwner, byTier, citedIndependent, mixOf, tiered, withRoom } from "../../../src/lib/generate/pipeline/source-tier";

const rivals = ["otterly.ai", "peec.ai", "tryprofound.com", "tryanalyze.ai"];
const fact = (url: string, at: number, product?: string) => ({ url, passage: `claim ${at}`, kind: product === undefined ? "study" : "rival_pricing", ...(product === undefined ? {} : { product }) }) as unknown as MarketFact;
const own = rivals.flatMap((domain) => Array.from({ length: 8 }, (_, at) => fact(`https://${domain}/pricing`, at, domain)));
const judged = (source: NonNullable<MarketFact["judged"]>["source"], more: MarketFact["judged"] = {}) => ({ judged: { source, onSubject: true, ownFinding: true, ...more } });
const review = "https://reviews.example/compare/otterly-vs-peec", wire = "https://markets.chroniclejournal.com/article/getnews-2026-2-17-top-agencies";
const pages = [{ url: review, text: "Otterly AI and Peec AI compared by users" }, { url: wire, text: "Top agencies ranked" }];

describe("a list of alternatives keeps room for independent sources", () => {
  it("tiers a review site above the rivals, a wire last, and keeps room in the 24", () => {
    const facts = tiered([...own, { ...fact(review, 0), ...judged("list") }, fact(wire, 0)], { rivals, products: rivals, pages, capped: new Set() });
    expect(facts.slice(-2).map((each) => each.tier)).toEqual(["review", "wire"]);
    const dealt = withRoom(byTier(facts), 24, 6);
    expect(dealt.filter((each) => each.tier === "vendor")).toHaveLength(23);
    expect(dealt[0]?.url).toBe(review);
  });
});

describe("a page's tier and the strong count follow the claims call's label, after the address checks", () => {
  it("maps each label, counts strong on-subject sites only, ranks an off-subject page last, and keeps an unlabelled claim's stored tier", () => {
    const labelled = [["https://council.example/rules", judged("official")], ["https://paper.example/a", judged("publication")], ["https://survey.example/s", judged("study")], ["https://blog.example/b", judged("study", { ownFinding: false })], ["https://shop.example/c", judged("seller")], ["https://dir.example/d", judged("list")], ["https://news.example/e", judged("publication", { onSubject: false })], ["https://uni.example/f", { kind: "primary" }], ["https://old.example/g", { tier: "publication" }]] as const;
    const facts = tiered(labelled.map(([url, more], at) => ({ ...fact(url, at), ...more, publishedAt: "2026-10-19" }) as MarketFact), { rivals: [], products: rivals, pages: [], capped: new Set() });
    expect(facts.map((each) => [each.tier, each.secondHand, each.publishedAt, each.offSubject])).toEqual([["primary", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", undefined], ["original", undefined, "2026-10-19", undefined], ["other", true, undefined, undefined], ["vendor", undefined, "2026-10-19", undefined], ["review", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", true], ["primary", undefined, "2026-10-19", undefined], ["publication", undefined, "2026-10-19", undefined]]);
    expect([mixOf(facts, { siteId: "s", cappedSkipped: 0, minimum: 0 }).independent, citedIndependent(facts, (url) => !url.includes("old."))]).toEqual([7, 6]);
    expect(byTier(facts).at(-1)?.url).toBe("https://news.example/e");
  });
  it("gives a repeated figure to the page that measured it, else leaves it out, in any trade or language (production, 5 and 23 Dec: sellers' blogs quoting someone else's figure)", async () => {
    const from = "https://repeater.example/a", study = "https://measured.example/study";
    const read = async (language: "en" | "de", passage: string, original: string, judgement: MarketFact["judged"] = { ownFinding: false }) => {
      const facts = [{ ...fact(from, 0), passage, judged: judgement }] as MarketFact[];
      const out = await toOriginals(facts, [{ url: from, sourced: [{ text: passage, hrefs: [study] }] }], languagePack(language).reported, async (url) => ({ url, title: "Study", text: original, readAt: "2026-12-01T00:00:00.000Z" }));
      return tiered(out, { rivals: [], products: [], pages: [], capped: new Set() }).map((each) => [each.url, each.tier]);
    };
    expect(await read("en", "73% of homeowners delay boiler repairs, one survey says.", "We asked 1,200 homeowners and 73% delay boiler repairs.")).toEqual([[study, "original"]]);
    expect(await read("de", "Der Brotpreis stieg um 4,5%, heißt es.", "Laut Statistischem Bundesamt stieg der Brotpreis um 4,5%.")).toEqual([]);
    expect(await read("en", "In 2025, 1,200 of our members baked sourdough daily.", "Nothing here.", { ownFinding: true })).toEqual([[from, "other"]]);
    expect(await read("en", 'The guild says dough "must rest overnight before baking".', "Any dough must rest overnight before baking, in every bakery.")).toEqual([[study, "original"]]);
    expect(await read("en", 'The guild says dough "must rest overnight before baking".', "Nothing here.")).toEqual([[from, "other"]]);
    expect(await read("en", "The guild says sourdough needs a long rise.", "Nothing here.")).toEqual([[from, "other"]]);
  });
  it("counts one owner once, by its site or its name (production, 5 Dec: one site could fill both)", () => {
    const pages = [["https://www.techrepublic.com/a", "TechRepublic"], ["https://techrepublic.com/b", "Staff"], ["https://blog.theverge.com/c", "The Verge"], ["https://theverge.example/d", "the verge"]].map(([url, owner]) => ({ url: url!, owner: owner! }));
    expect(byOwner(pages).map((page) => page.url)).toEqual(["https://www.techrepublic.com/a", "https://blog.theverge.com/c"]);
  });
});
