// A model answer cut off at the length limit, or refused, is bought once and recorded as what it was.
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { fakeCostContext, setEnvFixture } from "./harness";
import { toolUseMessage } from "../llm/fixtures";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));
setEnvFixture();
const { llm } = await import("../../src/lib/llm/index");
const { MARKET_SCHEMA, inferMarketFields } = await import("../../src/lib/market/infer/infer");
const { phraseQuestions, templateQuestions } = await import("../../src/lib/market/questions/phrase");
const { INFERENCE_MAX_OUTPUT_TOKENS } = await import("../../src/lib/config/constants");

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
const LARGEST = { buyer: words(40), job: words(40), category: words(5), synonyms: Array(4).fill(words(4)), differentiators: Array(5).fill(words(20)), notOurMarket: Array(6).fill(words(5)), watch: Array(4).fill(words(4)), categoryReason: words(40), kind: "local-service", servesCity: words(3), servesRegion: words(3) };

it("the largest schema-valid market answer fits its budget at three characters a token, and one cut off is asked once", async () => {
  expect(MARKET_SCHEMA.safeParse(LARGEST).success).toBe(true);
  expect(JSON.stringify(LARGEST).length / 3).toBeLessThanOrEqual(INFERENCE_MAX_OUTPUT_TOKENS["market-inference"]);
  vi.spyOn(console, "log").mockImplementation(() => {});
  createMock.mockReset().mockResolvedValue({ ...toolUseMessage(LARGEST, 14_404, INFERENCE_MAX_OUTPUT_TOKENS["market-inference"], "market_inference"), stop_reason: "max_tokens" });
  const evidence = { domain: "example.com", siteName: null, headline: null, measuredUnder: null, pages: [], products: [], claims: [], answers: [], ownSearches: [], topTens: [] };
  expect(await inferMarketFields(fakeCostContext("WEEK").ctx, evidence)).toMatchObject({ kind: "unmeasured" });
  expect(createMock).toHaveBeenCalledTimes(1);
});

it("a market answer may say the site names none only where its profile named none, and is then bought once", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const evidence = { domain: "example.com", siteName: null, headline: null, measuredUnder: null, pages: [], products: [], claims: [], answers: [], ownSearches: [], topTens: [] };
  const none = { buyer: "", job: "", category: "<UNKNOWN>", synonyms: [], differentiators: [], notOurMarket: [], watch: [], categoryReason: "", kind: "local-service", servesCity: "" };
  const ask = async (said: object, mayNameNone: boolean) => {
    createMock.mockReset().mockResolvedValue(toolUseMessage(said, 100, 100, "market_inference"));
    const got = await inferMarketFields(fakeCostContext("WEEK").ctx, evidence, undefined, mayNameNone);
    return [got.kind, got.kind === "unmeasured" ? got.because : got.value.category, createMock.mock.calls.length];
  };
  expect(await ask(none, true)).toEqual(["unmeasured", "market_not_named", 1]);
  expect(await ask(LARGEST, true)).toEqual(["measured", LARGEST.category, 1]);
  // A category with nothing beside it is no answer, on either path.
  expect((await ask({ ...none, category: "bakery" }, true))[2]).toBe(2);
  expect((await ask(none, false))[2]).toBe(2);
});
