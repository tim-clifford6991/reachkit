// A model answer cut off at the length limit, or refused, is bought once and recorded as what it was.
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { fakeCostContext, setEnvFixture } from "./harness";
import { toolUseMessage } from "../llm/fixtures";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));
setEnvFixture();
const { llm } = await import("../../src/lib/llm/index");
const { BRIEF_SCHEMA, readBrief } = await import("../../src/lib/market/infer/brief");
const { phraseQuestions, templateQuestions } = await import("../../src/lib/market/questions/phrase");
const { FACT_CHANGE_CALL, FACT_CORRECTION_GROUP, INFERENCE_MAX_OUTPUT_TOKENS, MARKET_TERMS } = await import("../../src/lib/config/constants");

it.each([["max_tokens", "cut_off"], ["refusal", "refusal"]])("stop_reason %s: one call, a schema-valid answer refused, logged %s", async (stop, kind) => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  createMock.mockReset().mockResolvedValue({ ...toolUseMessage({ page: "half" }, 100, 8192, "generate_fix"), stop_reason: stop });
  const got = await llm(fakeCostContext().ctx, { site: "generate.write_free", tier: "writer", input: { page: "p" }, schema: z.object({ page: z.string() }) });
  expect(createMock).toHaveBeenCalledTimes(1);
  expect(got).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
  const lines = log.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
  expect(lines).toContainEqual(expect.objectContaining({ failure: "parse", parseFailure: kind, retryExhausted: "deterministic" }));
  log.mockRestore();
});

it("a wording answer cut off at the limit is asked once, and every search keeps its template question", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const selected = ["emergency plumber", "boiler repair"].map((keyword, i) => ({ keyword, rank: i + 1 })) as unknown as Parameters<typeof templateQuestions>[0] & Parameters<typeof phraseQuestions>[1]["selected"];
  const cut = { questions: [{ id: "q1", text: "Who can fix a burst pipe tonight?" }] };
  createMock.mockReset().mockResolvedValue({ ...toolUseMessage(cut, 900, INFERENCE_MAX_OUTPUT_TOKENS["question-phrasing"], "question-phrasing"), stop_reason: "max_tokens" });
  expect(await phraseQuestions(fakeCostContext().ctx, { selected })).toMatchObject({ kind: "measured", value: templateQuestions(selected) });
  expect(createMock).toHaveBeenCalledTimes(1);
});

const words = (n: number): string => Array(n).fill("Wettbewerbs").join(" ");
const said = (n: number) => ({ text: words(n), quote: words(20) });
const LARGEST = {
  name: words(3), category: words(5), categoryReason: words(25), synonyms: Array(4).fill(words(4)), offeringType: words(2), kind: "local-service", reach: "local", servesCity: words(1), servesRegion: words(1),
  buyer: said(20), job: said(20), audienceTerms: Array(4).fill(words(3)), offerings: Array(4).fill({ name: words(3), category: words(3), weight: 0.25 }), products: Array(8).fill(words(3)), claims: Array(8).fill(words(12)),
  differences: Array(5).fill(said(12)), namedRivals: Array(5).fill(words(2)), brandTokens: Array(6).fill(words(1)), vocabulary: Array(12).fill(words(2)), notOurMarket: Array(6).fill(words(3)), watch: Array(4).fill(words(3)),
  terms: Array(MARKET_TERMS.MAX).fill({ term: words(3), otherMeaning: false }), needs: Array(MARKET_TERMS.NEEDS).fill(words(3)), industry: Array(4).fill({ name: words(4), domain: "destatis.de", sets: words(6) }),
  voice: { text: words(50), tone: words(2), person: words(2), vocabulary: Array(8).fill(words(1)) },
};
const evidence = { domain: "example.com", siteName: null, headline: null, measuredUnder: null, pages: [], answers: [], ownSearches: [], topTens: [] };
/** One brief asked of a model that answers `answer`. */
const ask = async (answer: object, named: string | null = null, stop?: string) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  createMock.mockReset().mockResolvedValue({ ...toolUseMessage(answer, 100, 100, "brief"), ...(stop === undefined ? {} : { stop_reason: stop }) });
  const got = await readBrief(fakeCostContext("WEEK").ctx, { evidence, from: { pages: [], hash: "" }, customer: {}, held: undefined, before: null, named, locale: { country: "DE", language: "de" }, at: new Date("2027-01-04") });
  return [got.kind, got.kind === "unmeasured" ? got.because : got.value.market.category, createMock.mock.calls.length];
};

it("the fullest brief fits its budget at three characters a token, and one cut off is asked once", async () => {
  expect(BRIEF_SCHEMA.safeParse(LARGEST).success).toBe(true);
  expect(JSON.stringify(LARGEST).length / 3).toBeLessThanOrEqual(INFERENCE_MAX_OUTPUT_TOKENS.brief);
  const [kind, , calls] = await ask(LARGEST, null, "max_tokens");
  expect([kind, calls]).toEqual(["unmeasured", 1]);
});

const list = (n: number, chars: number): string[] => Array(n).fill("x".repeat(chars));
const passage = { url: "x".repeat(50), words: "x".repeat(165) };
it.each<[keyof typeof INFERENCE_MAX_OUTPUT_TOKENS, object]>([
  ["site-knowledge", { offerings: Array(8).fill({ name: "x".repeat(20), features: list(8, 25), prices: list(8, 15), uses: list(8, 25) }), audience: list(8, 25), problems: list(8, 50), differentiators: Array(8).fill({ rival: "x".repeat(12), text: "x".repeat(100) }), proof: list(8, 150), questions: list(8, 60), integrations: list(8, 15), places: list(8, 15) }],
  ["first-page.read", { business: { name: "x".repeat(25), category: "x".repeat(35), sells: list(8, 30), town: "x".repeat(15), country: "GB", competitors: list(5, 20), tone: "x".repeat(150) }, questions: Array(10).fill({ need: "x".repeat(70), question: "x".repeat(90), title: "x".repeat(60), facts: Array(5).fill(passage) }), proof: Array(4).fill(passage) }],
  ["first-page.judge", { verdicts: Array(10).fill({ index: 9, met: "partly", best: "about_this_business", page: 19, about: "x".repeat(35), is: "this_need", lasts: "for_a_time", sameAs: 8, whose: "business", askFirst: false, asked: "sometimes", ask: "x".repeat(90), title: "x".repeat(60) }), proof: Object.fromEntries(list(4, 8).map((each, i) => [`${each}_${i}`, "business"])), speaks: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`fact_10_${i}`, "customer"])) }],
  ["generate.news_fit", { results: Array(8).fill({ result: 8, about: false, event: false, sensitive: false, names: "x".repeat(80) }) }],
  ["generate.fact_correct", { spans: Array(FACT_CORRECTION_GROUP.places).fill({ id: 11, text: "x".repeat(FACT_CORRECTION_GROUP.chars / FACT_CORRECTION_GROUP.places), stays: "holders" }) }],
  ["generate.fact_change", { changes: Array(FACT_CHANGE_CALL.lost).fill({ page: 9, kind: "price", unit: "€", old: ["49"], now: "x".repeat(FACT_CHANGE_CALL.chars / FACT_CHANGE_CALL.lost / 2) }) }],
])("%s: the largest answer asked for fits its limit", (site, answer) => {
  expect(JSON.stringify(answer).length / 3.5).toBeLessThanOrEqual(INFERENCE_MAX_OUTPUT_TOKENS[site]);
});

it("a brief of a site that names no market is bought once, and is read under the market the site is held in", async () => {
  const none = { ...LARGEST, category: "<UNKNOWN>", buyer: { text: "", quote: "" }, job: { text: "", quote: "" } };
  expect(await ask(none)).toEqual(["unmeasured", "market_not_named", 1]);
  expect(await ask(none, "bakery")).toEqual(["measured", "bakery", 1]);
  expect(await ask(LARGEST)).toEqual(["measured", LARGEST.category, 1]);
  // A category with nobody who buys it is half an answer.
  expect((await ask({ ...none, category: "bakery" }))[2]).toBe(2);
});
