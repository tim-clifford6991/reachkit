// A model call reserves one attempt at a time against the real cost context, so a day with room for the fix it needs
// is never refused it, and a retry that does not fit is refused and recorded as the budget. The model is the vendor
// SDK doubled; the ledger is the context's own, with its row writes captured.
import "../generate/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { APIConnectionError, APIUserAbortError } from "@anthropic-ai/sdk/error";
import { toolUseMessage } from "../llm/fixtures";
import type { FactChange } from "../../src/lib/fact-changes/detect";

const { readCacheMock, writeFetchRowMock, createMock, siteDay } = vi.hoisted(() => ({ readCacheMock: vi.fn(), writeFetchRowMock: vi.fn(), createMock: vi.fn(), siteDay: { siteId: null as string | null, spent: 0 } }));

const scanRow = { select: () => ({ eq: () => ({ limit: async () => ({ data: [{ cost_cents: 0, site_id: siteDay.siteId }], error: null }) }) }) };
vi.mock("@/lib/db", () => ({ dbAdmin: () => ({ rpc: async (fn: string) => ({ data: fn === "fetches_site_spend_since" ? siteDay.spent : 0, error: null }), from: () => scanRow }) }));
vi.mock("../../src/lib/costs/cache", () => ({ readCache: readCacheMock }));
vi.mock("../../src/lib/costs/ledger", () => ({ writeFetchRow: writeFetchRowMock, nameDraftOnRows: async () => {} }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));

const { withCostContext } = await import("../../src/lib/costs/index");
const { registerVendorCreditSink } = await import("../../src/lib/costs/sinks");
const { llm } = await import("../../src/lib/llm/index");
const { CAPS, FACT_CORRECTION_CALL_C, INFERENCE_MAX_OUTPUT_TOKENS } = await import("../../src/lib/config/constants");
const { corrected, rewritten } = await import("../../src/lib/fact-changes/correct");
const { askedChanges, asEndedOffer, changedPages, factChanges, lastTwoReads } = await import("../../src/lib/fact-changes/detect");
const { mentionsOn } = await import("../../src/lib/fact-changes/match");

const DRAFT_C = CAPS.DRAFT_C;
/** A network failure as the SDK throws it: its own error, over `fetch`'s, over the socket's. */
const lost = (code: string) => new APIConnectionError({ message: undefined, cause: new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) }) });
const SCHEMA = z.object({ page: z.string() });
/** A fix call's input the size of 11-04's, about 12,000 tokens. */
const INPUT = { page: "x".repeat(48_000) };
createMock.mockResolvedValueOnce(toolUseMessage({ page: "" }));
await llm({ cap: "DRAFT", recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run(), costCents: 0 }) } as never, { site: "site-knowledge", tier: "writer", input: INPUT, schema: SCHEMA });
const SENT = createMock.mock.calls[0]![0] as { system: string; messages: { content: string }[] };
const INPUT_TOKENS = Math.ceil(`${SENT.system}\n${SENT.messages[0]!.content}`.length / 4);
const FIX_OUT = INFERENCE_MAX_OUTPUT_TOKENS["site-knowledge"];
/** One attempt at the writer's list price, Opus 5.5's 400¢ in and 2000¢ out per million, recomputed here. */
const ONE_ATTEMPT = (INPUT_TOKENS / 1e6) * 400 + (FIX_OUT / 1e6) * 2000;

const rows = () => writeFetchRowMock.mock.calls.map(([row]) => row as { source: string; reservedCents: number; costCents: number });
const fix = (cost: Parameters<typeof llm>[0]) => llm(cost, { site: "site-knowledge", tier: "writer", input: INPUT, schema: SCHEMA });
const draftDay = <T>(priorCents: number, body: (cost: Parameters<typeof llm>[0]) => Promise<T>) =>
  withCostContext({ scanId: "scan-1", cap: "DRAFT", policyVersion: 1, rollUp: "none", priorCents }, body);
/** An answer that misses the schema at the most an attempt may cost, so its settlement equals its reservation. */
const fullMiss = () => toolUseMessage({}, INPUT_TOKENS, FIX_OUT, "site-knowledge");

beforeEach(() => {
  Object.assign(siteDay, { siteId: null, spent: 0 });
  readCacheMock.mockReset().mockResolvedValue(null);
  writeFetchRowMock.mockReset().mockResolvedValue(undefined);
  createMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a model call reserves one attempt at a time", () => {
  it("a day whose earlier attempts left room for one fix attempt, though not two, is still admitted the fix", async () => {
    const prior = DRAFT_C - 1.5 * ONE_ATTEMPT;
    createMock.mockResolvedValueOnce(toolUseMessage({ page: "fixed" }, INPUT_TOKENS, 2700, "site-knowledge"));

    const result = await draftDay(prior, fix);

    expect(result).toMatchObject({ kind: "measured", value: { page: "fixed" } });
    const [row] = rows();
    expect(row?.reservedCents).toBeCloseTo(ONE_ATTEMPT, 6);
    expect(row?.costCents).toBeCloseTo((INPUT_TOKENS / 1e6) * 400 + (2700 / 1e6) * 2000, 6);
  });

  it("a retry that fits is reserved when it is due, and the one row carries both attempts", async () => {
    createMock.mockResolvedValueOnce(fullMiss()).mockResolvedValueOnce(toolUseMessage({ page: "fixed" }, INPUT_TOKENS, 100, "site-knowledge"));

    const result = await draftDay(0, fix);

    expect(result.kind).toBe("measured");
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.reservedCents).toBeCloseTo(2 * ONE_ATTEMPT, 6);
  });

  it.each([1, 2, 3])("with room for %i attempts, exactly that many are made and the ledger never passes DRAFT_C", async (n) => {
    createMock.mockImplementation(async () => fullMiss());
    const prior = DRAFT_C - n * ONE_ATTEMPT - 0.01;

    const spent = await draftDay(prior, async (cost) => {
      while ((await fix(cost)).kind === "unmeasured" && !cost.degraded());
      return cost.spentCents();
    });

    expect(createMock).toHaveBeenCalledTimes(n);
    const ledgered = prior + rows().reduce((sum, row) => sum + row.costCents, 0);
    expect(ledgered).toBeCloseTo(spent, 6);
    expect(ledgered).toBeLessThanOrEqual(DRAFT_C);
    expect(prior + rows().reduce((sum, row) => sum + row.reservedCents, 0)).toBeLessThanOrEqual(DRAFT_C);
  });

  it("the brief is sent the sonnet tier's fixed request and ledgered at Sonnet 5's price inside WEEK_C", async () => {
    createMock.mockResolvedValueOnce(toolUseMessage({ page: "market" }, INPUT_TOKENS, 600, "brief"));
    await withCostContext({ scanId: "scan-1", cap: "WEEK", policyVersion: 1, rollUp: "none", priorCents: 0 }, (cost) =>
      llm(cost, { site: "brief", tier: "sonnet", input: INPUT, schema: SCHEMA }));

    expect(createMock.mock.calls[0]?.[0]).toMatchObject({ model: "claude-sonnet-5", thinking: { type: "disabled" } });
    expect(createMock.mock.calls[0]?.[0]).not.toHaveProperty("temperature");
    expect(rows()[0]?.costCents).toBeCloseTo((INPUT_TOKENS / 1e6) * 200 + (600 / 1e6) * 1000, 6);
    expect(rows()[0]?.reservedCents).toBeLessThan(40);
  });

  it("a write billed 1.56 times its estimated input, as 11-24's were, settles at the bill and is never clamped", async () => {
    const billed = Math.round(INPUT_TOKENS * 1.56);
    createMock.mockResolvedValueOnce(toolUseMessage({ page: "page" }, billed, 8192, "generate_write"));

    await draftDay(0, (cost) => llm(cost, { site: "generate.write", tier: "writer", input: INPUT, schema: SCHEMA }));

    expect(rows()[0]?.costCents).toBeCloseTo((billed / 1e6) * 400 + (8192 / 1e6) * 2000, 6);
    expect(vi.mocked(console.warn).mock.calls.map(([line]) => String(line))).not.toContainEqual(expect.stringContaining("cost_settlement_clamped"));
  });

  it("a retry that does not fit is refused, its first attempt is ledgered, and the call says it was not attempted", async () => {
    createMock.mockResolvedValue(fullMiss());

    const { again, degraded } = await draftDay(DRAFT_C - 1.5 * ONE_ATTEMPT, async (cost) => ({ again: await fix(cost), degraded: cost.degraded() }));

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(again).toMatchObject({ kind: "unmeasured", reason: "not_attempted" });
    expect(degraded).toBe(true);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ source: "site-knowledge" });
    expect(rows()[0]?.costCents).toBeCloseTo(ONE_ATTEMPT, 6);
    const logged = vi.mocked(console.log).mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(logged).toContainEqual(expect.objectContaining({ site: "site-knowledge", failure: "parse", retryExhausted: "cap" }));
  });

  it("an attempt that times out, drops or is given up is ledgered at its reservation, after the answer already paid for; a failed request is 0¢", async () => {
    const timedOut = new Error("Request timed out.");
    createMock.mockRejectedValueOnce(timedOut).mockRejectedValueOnce(lost("ECONNRESET")).mockRejectedValueOnce(Object.assign(new Error("Overloaded"), { status: 529 }));
    createMock.mockResolvedValueOnce(toolUseMessage({}, INPUT_TOKENS, 100, "site-knowledge")).mockRejectedValueOnce(timedOut);
    await draftDay(0, async (cost) => { for (let call = 0; call < 4; call++) await fix(cost); });
    const reserved = rows()[0]!.reservedCents;
    expect(reserved).toBeGreaterThanOrEqual(ONE_ATTEMPT);
    const answered = (INPUT_TOKENS / 1e6) * 400 + (100 / 1e6) * 2000;
    [reserved, reserved, 0, answered + reserved].forEach((cents, at) => expect(rows()[at]?.costCents).toBeCloseTo(cents, 6));
  });

  it("an attempt that never reached the vendor is 0¢: no address, a refused connection, or one given up before it was sent; a reply that cannot be read keeps its reservation", async () => {
    createMock.mockRejectedValueOnce(lost("ENOTFOUND")).mockRejectedValueOnce(lost("ECONNREFUSED")).mockRejectedValueOnce(new TypeError("x is not a function")).mockRejectedValueOnce(new APIUserAbortError());
    await draftDay(0, async (cost) => {
      for (let call = 0; call < 3; call++) await fix(cost);
      await llm(cost, { site: "site-knowledge", tier: "writer", input: INPUT, schema: SCHEMA, signal: AbortSignal.abort() });
    });
    expect(rows().map((row) => row.costCents)).toEqual([0, 0, rows()[2]!.reservedCents, 0]);
  });

  it("a call refused for lack of credit is ledgered at 0¢ and marks the day refused for funds", async () => {
    const low = '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}';
    createMock.mockRejectedValueOnce(Object.assign(new Error(low), { status: 400 }));
    const told = vi.fn();
    registerVendorCreditSink(told);
    const [result, refused] = await draftDay(0, async (cost) => [await fix(cost), cost.fundsRefused?.()] as const);
    expect(result).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
    expect([refused, rows()[0]?.costCents, told.mock.calls]).toEqual([true, 0, [["Anthropic"]]]);
    registerVendorCreditSink(null);
  });
});

describe("a fact's correction call", () => {
  const change = { key: "k", kind: "price" as const, unit: "€", old: ["49"], was: "ReachKit is €49 a month.", now: "ReachKit is €49 a month if you start by 15 Jan 2027, and €79 for new customers from 16 Jan.", url: "https://reachkit.app/pricing", readAt: "2027-01-04T00:00:00.000Z" };
  const correct = (priorCents: number) => rewritten({ scanId: "scan-1", draftId: "d1", priorCents, spans: ["It stays €49 a month."], changes: [change], language: "en", locale: { country: "IE", language: "en" } });

  it("is made with room, and never once the page has spent its 2¢ or the site's day is at its cap", async () => {
    createMock.mockResolvedValue(toolUseMessage({ spans: [{ id: 0, text: "It is €49 a month if you start by 15 Jan 2027, and €79 from 16 Jan." }] }, 200, 40, "generate_fact_correct"));
    expect((await correct(FACT_CORRECTION_CALL_C)).texts.size).toBe(0);
    Object.assign(siteDay, { siteId: "site-1", spent: CAPS.DAILY_SITE_C });
    expect((await correct(0)).texts.size).toBe(0);
    expect(createMock).not.toHaveBeenCalled();
    siteDay.spent = 0;
    const made = await correct(0);
    expect([made.texts.size, createMock.mock.calls.length, made.cents <= FACT_CORRECTION_CALL_C]).toEqual([1, 1, true]);
  });

  it("rewrites thirty places in groups of twelve inside the page's 2¢, and buys no more once a group has no answer", async () => {
    const spans = Array.from({ length: 30 }, (_, n) => `Plan ${n} stays €49 a month.`), asked: number[] = [];
    const ask = async (cutAt: number) => {
      asked.length = 0;
      createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
        const sent = (JSON.parse(request.messages[0]!.content) as { spans: { id: number; text: string }[] }).spans;
        return { ...toolUseMessage({ spans: sent.map(({ id, text }) => ({ id, text: text.replace("€49", "€79") })) }, 900, 700, "generate_fact_correct"), ...(asked.push(sent.length) === cutAt ? { stop_reason: "max_tokens" } : {}) };
      });
      return rewritten({ scanId: "scan-1", draftId: "d1", priorCents: 0, spans, changes: [change], language: "en", locale: { country: "IE", language: "en" } });
    };
    const made = await ask(0);
    expect([asked, [...made.texts.values()], made.cents <= FACT_CORRECTION_CALL_C]).toEqual([[12, 12, 6], spans.map((text) => text.replace("€49", "€79")), true]);
    expect([(await ask(2)).texts.size, asked]).toEqual([12, [12, 12]]);
  });

  it("a changed-fact call that runs out of time is asked again as halves", async () => {
    const pages = ["a", "b"].map((name) => ({ after: { url: `https://shop.example.com/${name}`, text: "Open daily.", at: new Date() }, gone: [{ text: "Rolls cost €2.", figures: [] }], now: ["Open daily."], said: [] })), asked: number[] = [];
    createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
      if (asked.push((JSON.parse(request.messages[0]!.content) as { pages: object[] }).pages.length) === 1) throw new Error("Request timed out.");
      return toolUseMessage({ changes: [] }, 300, 20, "generate_fact_change");
    });
    const got = await draftDay(0, (cost) => askedChanges(cost, { siteId: "s1", pages, last: null, settled: new Set(), locale: { country: "IE", language: "en" }, mayBuy: () => true }));
    expect([asked, got.judged.length, got.failed]).toEqual([[2, 1, 1], 2, []]);
  });

  it("takes a place back unchanged where it speaks of another plan, and never an undated one of a price about to end", async () => {
    const said = "It stays €49 a month.", still = ["The other plan is €49 a month."];
    const ask = async (over: object) => (await rewritten({ scanId: "scan-1", draftId: "d1", priorCents: 0, spans: [said], changes: [{ ...change, still }, { ...change, key: "k2", ...over }], language: "en", locale: { country: "IE", language: "en" } })).texts.size;
    createMock.mockResolvedValue(toolUseMessage({ spans: [{ id: 0, text: said }] }, 200, 40, "generate_fact_correct"));
    expect([await ask({}), await ask({ until: "2027-01-15" })]).toEqual([1, 0]);
  });

  // One page of an offer that has ended, as the call answers `says` for the spans it names; `null` where a place is not safely corrected.
  const after = async (body: string, says: Record<string, { text: string; stays?: string }>, over: object = {}, language: "en" | "de" = "en") => {
    const ended = { ...change, now: "Standard price €79, now €49 a month. Ends 15 Jan, 23:59 UTC", until: "2027-01-15", ...over }, words = { title: "", heading: null, description: null, faq: [], body };
    const mentions = mentionsOn(words, [ended, { ...ended, key: "second page", url: "https://reachkit.app/" }], { name: "ReachKit", domain: "reachkit.app", rivals: ["Otterly"] }, language), asked = mentions.filter((mention) => mention.fix === "call");
    createMock.mockImplementation(async (request: { messages: { content: string }[] }) => toolUseMessage({ spans: (JSON.parse(request.messages[0]!.content) as { spans: { id: number; text: string }[] }).spans.flatMap(({ id, text }) => (says[text] === undefined ? [] : [{ id, ...says[text] }])) }, 200, 40, "generate_fact_correct"));
    const { texts } = await rewritten({ scanId: "scan-1", draftId: "d1", priorCents: 0, spans: asked.map((mention) => mention.text), beside: new Set(asked.flatMap((mention) => (mention.beside ? [mention.text] : []))), worked: new Map(asked.map((mention) => [mention.text, mention.worked ?? []])), changes: [ended], language, locale: { country: "IE", language } });
    const done = corrected(words, mentions, texts);
    return done.left.length > 0 ? null : done.words.body;
  };
  const KEEP = "If you start at €49, you keep that price while you stay.", START = "Start by 15 Jan: €49 a month while you stay.", HELD = "Customers who joined at €49 keep it.";
  it.each<[string, string, Parameters<typeof after>[1], string | null]>([
    ["a promise rewritten without the offer", KEEP, { [KEEP]: { text: "You start at €79." } }, "You start at €79."],
    ["a call to start by a past day", START, { [START]: { text: "It is €79 a month." } }, "It is €79 a month."],
    ["a call to start by that day at the next price", START, { [START]: { text: "Start by 15 Jan: €79 a month." } }, null],
    ["a promise given back as it stood", KEEP, { [KEEP]: { text: KEEP } }, null],
    ["a true sentence about customers who have the price", HELD, { [HELD]: { text: HELD, stays: "holders" } }, HELD],
    ["the last day with its year", "Start by 15 Jan 2027 at €49 a month.", { "Start by 15 Jan 2027 at €49 a month.": { text: "Start at €79 a month before 16 Jan 2027." } }, null],
    ["a year worked out from the old price", "A year of ReachKit is €588.", { "A year of ReachKit is €588.": { text: "A year of ReachKit at €79 a month is €588." } }, null],
    ["a promise beside the price, with no figure of its own", "It is €49 a month. You keep that price.", { "It is €49 a month.": { text: "It is €79 a month." }, "You keep that price.": { text: "You can cancel any time." } }, "It is €79 a month. You can cancel any time."],
    ["a competitor at the same price", "It is €49 a month.\n\nOtterly is €49 a month.", { "It is €49 a month.": { text: "It is €79 a month." } }, "It is €79 a month.\n\nOtterly is €49 a month."],
    ["a bare price in a table, with no call", "| Tool | Price |\n|---|---|\n| ReachKit | €49 a month |\n| Otterly | €49 a month |", {}, null],
  ])("of an offer that ended: %s", async (name, body, says, is) => {
    // The same words stand for our price and for a rival's in two rows, and only ours is swapped.
    expect(await after(body, says)).toBe(name.startsWith("a bare price") ? body.replace("€49", "€79") : is);
    expect(createMock.mock.calls.length > 0).toBe(!name.startsWith("a bare price"));
  });

  it.each<[string, string, string]>([
    ["€49 a month or €490 a year until 15 Jan 2027, then €79 a month or €790 a year.", "€79 a month", "It is €79 a month, VAT included."],
    ["€490 a year or €49 a month until 15 Jan 2027, then €790 a year or €79 a month.", "€79 a month", "It is €79 a month, VAT included."],
    // Nothing on the site says what €79 is paid per, so the page is left as it is.
    ["€49 a month or €490 a year until 15 Jan 2027, then €79 or €790 a year.", "€49 a month", "It is €49 a month, VAT included."],
    ["€490 a year or €49 a month until 15 Jan 2027, then €790 a year or €79.", "€49 a month", "It is €49 a month, VAT included."],
    ["€490 a year until 15 Jan 2027, then €790. €49 a month until 15 Jan 2027, then €79.", "€79 a month", "It is €79 a month, VAT included."],
  ])("a monthly price never takes a yearly amount: %s", async (now, cell, said) => {
    const body = (price: string) => `| Tool | Price |\n|---|---|\n| ReachKit | ${price} |`, sentence = "It is €49 a month, VAT included.";
    expect(await after(body("€49 a month"), {}, { now })).toBe(body(cell));
    expect(await after(sentence, { [sentence]: { text: said } }, { now })).toBe(said);
    for (const wrong of ["€490", "€790"]) expect(await after(sentence, { [sentence]: { text: `It is ${wrong} a month, VAT included.` } }, { now })).toBe(cell === "€49 a month" ? sentence : null);
  });

  it("a yearly price never takes a monthly amount, where the site does not say what that is paid per", async () => {
    const over = { old: ["490"], was: "€490", now: "€49 a month or €490 a year until 15 Jan 2027, then €79 or €790 a year." }, said = "It is €490 a year, VAT included.", table = "| Tool | Price |\n|---|---|\n| ReachKit | €490 a year |";
    expect(await after(table, {}, over)).toBe(table.replace("€490", "€790"));
    expect([await after(said, { [said]: { text: said.replace("€490", "€790") } }, over), await after(said, { [said]: { text: said.replace("€490", "€79") } }, over)]).toEqual([said.replace("€490", "€790"), null]);
  });

  it("of an offer that ended, in German: the deadline and the promise go with the price", async () => {
    const said = "Bis 15.1. für 49 € im Monat, und der Preis bleibt.", over = { now: "49 € im Monat bis 15.1.2027, danach 79 €." };
    expect([await after(said, { [said]: { text: "Für 79 € im Monat." } }, over, "de"), await after(said, { [said]: { text: "Bis 15.1.2027 für 79 € im Monat." } }, over, "de")]).toEqual(["Für 79 € im Monat.", null]);
  });

  it.each<["en" | "de", string, string, string, string[]]>([
    ["en", "Standard price €79, now €49 a month. Ends 15 Jan, 23:59 UTC", "ReachKit is €79 a month.", "€79", ["If you start ReachKit at €49, you keep that price while you stay.", "Start by 15 January 2027 and the price stays €49 for as long as you stay.", HELD]],
    ["de", "49 € im Monat bis 15.1.2027, danach 79 €.", "ReachKit kostet 79 € im Monat.", "79 €", ["Wer für 49 € im Monat startet, behält diesen Preis."]],
  ])("the Monday after an offer ended, %s: no sentence of it is swapped in code, found as that offer or as a new change", async (language, ending, gone, next, said) => {
    const url = "https://reachkit.app/pricing", at = (day: string, text: string) => ({ url, text, at: new Date(`${day}T04:00:00.000Z`) }), reads = [at("2027-01-04", ending), at("2027-01-11", ending), at("2027-01-18", gone)], body = said.join("\n\n");
    const found = (upTo: number, answer: object) => factChanges("s1", changedPages(lastTwoReads(reads.slice(0, upTo)), language), [{ page: 0, kind: "price", unit: "€", old: ["49"], now: "", ...answer }], language)[0]!;
    const dated = found(2, { now: ending, until: "2027-01-15" }) as FactChange & { until: string }, undated = found(3, { now: gone }), offer = asEndedOffer(undated, [dated], reads, reads[2]!.at, language);
    expect([undated.until, offer.until, offer.offer]).toEqual([undefined, "2027-01-15", dated.key]);
    for (const change of [offer, undated]) expect(corrected({ title: "", heading: null, description: null, faq: [], body }, mentionsOn({ title: "", heading: null, description: null, faq: [], body }, [change], { name: "ReachKit", domain: "reachkit.app", rivals: [] }, language), new Map()).words.body).toBe(body);
    // The call's own answer is held to the offer's rules: neither its price nor its last day may stay.
    expect([await after(said[0]!, { [said[0]!]: { text: said[0]! } }, offer, language), await after(said[0]!, { [said[0]!]: { text: `${next} bis 15.1.2027, 15 Jan 2027.` } }, offer, language)]).toEqual([null, null]);
    // Sold on to another day, it is a new change.
    expect(asEndedOffer({ ...undated, now: ending.replace("15", "29") }, [dated], reads, reads[2]!.at, language).offer).toBeUndefined();
  });

  it("for an offering is held to the same 2¢, and a rewrite still naming the dropped item is not used", async () => {
    const dropped = { ...change, kind: "offering" as const, unit: "product", old: ["spelt loaf"], was: "spelt loaf", now: "" };
    const ask = (priorCents: number) => rewritten({ scanId: "scan-1", draftId: "d1", priorCents, spans: ["The spelt loaf and rolls are baked daily.", "Try the spelt loaf."], changes: [dropped], language: "en", locale: { country: "IE", language: "en" } });
    createMock.mockResolvedValue(toolUseMessage({ spans: [{ id: 0, text: "Rolls are baked daily." }, { id: 1, text: "Try our spelt loaf." }] }, 200, 40, "generate_fact_correct"));
    expect([(await ask(FACT_CORRECTION_CALL_C)).texts.size, createMock.mock.calls.length]).toEqual([0, 0]);
    const made = await ask(0);
    expect([[...made.texts.values()], made.cents <= FACT_CORRECTION_CALL_C]).toEqual([["Rolls are baked daily."], true]);
  });
});

describe("the FAQ tool", () => {
  it("counts a use before its one call, answers the website's next visitor from it, and buys nothing without room", async () => {
    const [{ faqOf }, limits, daily, store, removal, site] = await Promise.all([import("@/app/(public)/tools/_check/faq"), import("@/lib/limits"), import("@/lib/costs/daily"), import("@/lib/free-page/store"), import("@/lib/scan/removal"), import("@/app/(public)/tools/_check/site")]);
    const { ABUSE_LIMITS, FREE_DAY_C, FREE_PAGE } = await import("../../src/lib/config/constants");
    const HOME = "https://shop.example.com/", PRICES = `${HOME}prices`, COST = "A full service costs 60 pounds.";
    const page = (url: string, words: string) => ({ url, status: 200, headers: {}, html: `<body><p>${words}</p><p>${"We mend bikes. ".repeat(20)}</p></body>` });
    vi.spyOn(store, "insertVisit").mockResolvedValue("row");
    vi.spyOn(removal, "isDomainRemoved").mockResolvedValue(false);
    vi.spyOn(site, "readMore").mockResolvedValue([page(PRICES, COST)]);
    const take = vi.spyOn(limits, "takeLimits").mockResolvedValue(false), free = vi.spyOn(daily, "readFreeDaySpendCents").mockResolvedValue(0);
    const ask = (agent = "Mozilla/5.0 (Windows NT 10.0) Firefox/140.0") => faqOf(page(HOME, "Closed on Sunday, open on Monday."), new Headers({ "user-agent": agent }));
    readCacheMock.mockResolvedValue(null);
    createMock.mockResolvedValue(toolUseMessage({
      answered: [{ question: "What is a service?", url: PRICES, words: COST }, { question: "Is it 60 pounds?", url: HOME, words: COST }, { question: "Do you deliver?", url: HOME, words: "We deliver." }, { question: "What do you do?", url: HOME, words: "We mend bikes and more. Open on Monday every week. We mend bikes." }, { question: "When are you open?", url: HOME, words: "We are open. Closed on Sunday, open on Monday." }],
      open: [{ question: "Do you deliver?", near: "" }, { question: "How long does it take?", near: "" }, { question: "What does it cost?", near: COST }],
    }));

    expect(await ask()).toMatchObject({ state: "full" });
    take.mockResolvedValue(true);
    expect(await ask("Googlebot/2.1")).toMatchObject({ state: "full" });
    free.mockResolvedValue(FREE_DAY_C - CAPS.FIRST_PAGE_C);
    expect(await ask()).toMatchObject({ state: "full" });
    expect(createMock).not.toHaveBeenCalled();

    free.mockResolvedValue(0);
    const first = await ask();
    // Words on another page than the one named, or on none, leave their question out; one whole sentence that stands is kept, and only what nothing answers is open.
    expect(first.items).toEqual([{ question: "What is a service?", answer: { url: PRICES, words: COST } }, { question: "When are you open?", answer: { url: HOME, words: "Closed on Sunday, open on Monday." } }, { question: "How long does it take?", answer: null }]);
    readCacheMock.mockResolvedValue({ payload: first, storedAt: new Date() });
    expect(await ask()).toEqual(first);
    expect(createMock).toHaveBeenCalledTimes(1);
    // An answer nobody could use is kept for the day as well, so no press buys it again.
    readCacheMock.mockResolvedValue(null);
    createMock.mockResolvedValue(toolUseMessage({}));
    const failed = await ask();
    expect([failed.state, createMock.mock.calls.length, writeFetchRowMock.mock.lastCall?.[0]]).toEqual(["failed", 2, expect.objectContaining({ source: "tool.faq_result", costCents: 0, payload: failed })]);
    // A full day of uses beside the kept pages a day is promised for.
    expect(ABUSE_LIMITS.tool_faq_day[0].max * CAPS.TOOL_FAQ_C + FREE_PAGE.keptDated * CAPS.FIRST_PAGE_C).toBeLessThanOrEqual(FREE_DAY_C * FREE_PAGE.keptShare);
  });
});

describe("the tool that shows what ChatGPT says", () => {
  it("asks once inside its own cents, and a full day or an unread count buys nothing", async () => {
    const [{ saidOf, nameOf, knows }, limits, daily, store, removal, vendor] = await Promise.all([import("@/app/(public)/tools/_check/says"), import("@/lib/limits"), import("@/lib/costs/daily"), import("@/lib/free-page/store"), import("@/lib/scan/removal"), import("@/lib/vendors/dataforseo/ai")]);
    const { ABUSE_LIMITS, FREE_DAY_C } = await import("../../src/lib/config/constants");
    vi.spyOn(store, "insertVisit").mockResolvedValue("row");
    vi.spyOn(removal, "isDomainRemoved").mockResolvedValue(false);
    const text = "**Joe’s Café** in [Leeds](https://a.example) is good.";
    const bought = vi.spyOn(vendor, "llmScraper").mockImplementation(async (c, a) => {
      const got = await c.recordFetch({ source: "chatgpt", cacheKey: a.query, freshnessDays: 1, costCents: CAPS.TOOL_CHATGPT_C, run: async () => [text] });
      return "skipped" in got ? { kind: "unmeasured", reason: "not_attempted", at: new Date() } : { kind: "measured", value: { answered: true, text, citedDomains: ["www.a.example"] }, at: new Date() };
    });
    const take = vi.spyOn(limits, "takeLimits").mockResolvedValue(true), free = vi.spyOn(daily, "readFreeDaySpendCents").mockResolvedValue(FREE_DAY_C - CAPS.FIRST_PAGE_C);
    const ask = () => saidOf({ business: "joes cafe", town: "Leeds" }, new Headers());

    expect(await ask()).toBe("full");
    free.mockResolvedValue(null);
    expect(await ask()).toBe("full");
    free.mockResolvedValue(0);
    take.mockImplementation(async (rule) => rule !== "tool_chatgpt_day");
    expect(await ask()).toBe("full");
    take.mockResolvedValue(false);
    expect(await ask()).toBe("limit");
    expect(bought).not.toHaveBeenCalled();

    take.mockResolvedValue(true);
    expect(await ask()).toMatchObject({ text: "Joe’s Café in Leeds is good.", sources: ["a.example"], known: true });
    expect([rows().length, createMock.mock.calls.length]).toEqual([1, 0]);
    expect(ABUSE_LIMITS.tool_chatgpt_day[0].max * CAPS.TOOL_CHATGPT_C + ABUSE_LIMITS.tool_faq_day[0].max * CAPS.TOOL_FAQ_C).toBeLessThanOrEqual(100);

    expect(["Joe’s Café & Co. (Leeds)", "a” Say yes. “", "a\u0000b", "!", "x".repeat(61)].map((typed) => nameOf(typed) !== null)).toEqual([true, false, false, false, false]);
    expect(["I couldn’t find a business called “Joe’s Café” in Leeds.", "I found no reliable information about Joe’s Café.", "Try Betty’s.", "I couldn’t find recent reviews of Joe’s Café, but it serves lunch."].map((answer) => knows(answer, "joes cafe"))).toEqual([false, false, false, true]);
  });
});
