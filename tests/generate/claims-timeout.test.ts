// A claims call that times out or is cut off costs the page none of its top results: they are dealt across calls and the call is tried again in halves.
import "./env";
import { expect, it, vi } from "vitest";
import type { CostContext } from "../../src/lib/costs";
import { toolUseMessage } from "../llm/fixtures";
import { missingFrom, meetsStandard } from "../../src/lib/generate/standard";
import { RESEARCH } from "../../src/lib/config/constants";
import { opportunity, pack, report, SITE_ID } from "./fixtures";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));
// A rival's home page links its prices, so its own pages are found without a network.
vi.mock("../../src/lib/generate/pipeline/read-page", async (actual) => ({ ...(await actual<object>()), fetchBody: async (url: string) => (/\.(?:xml|txt)$/.test(url) ? null : { url, html: '<a href="/pricing">Pricing</a>', readAt: new Date() }) }));
const { researchFor } = await import("../../src/lib/generate/research-queue");
const { readClaims } = await import("../../src/lib/generate/pipeline/claims-read");
const { pairedRival } = await import("../../src/lib/generate/pipeline/source-tier");
const { researchMarket } = await import("../../src/lib/generate/pipeline/research");

const cost = { recordFetch: async (call: { run: () => Promise<unknown> }) => ({ payload: await call.run(), fresh: true, costCents: 0, storedAt: null }), capHit: () => false, spentCents: () => 0, degraded: () => false } as unknown as CostContext;
const said = (at: number) => `Study ${at} finds that buyers compare three plans before they pay.`;
const pages = Array.from({ length: 13 }, (_, at) => ({ url: `https://source${at}.example/`, title: `Source ${at}`, text: said(at), readAt: "2026-11-21T00:00:00.000Z", ...(at < 3 ? { kind: "top_result" as const } : { kind: "rival_pricing" as const, product: `rival${at}.example` }) }));

const cutOff = { ...toolUseMessage({ claims: [], pages: [] }, 23_000, 2560), stop_reason: "max_tokens" };

it.each([["timing out", () => Promise.reject(new Error("Request timed out."))], ["cut off", async () => cutOff]])("the first claims call %s still leaves claims from every top result", async (_how, fails) => {
  createMock.mockReset().mockImplementationOnce(fails);
  createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
    const quotes = [...request.messages[0]!.content.matchAll(/Study \d+ finds that buyers compare three plans before they pay\./g)].map((match) => match[0]);
    return toolUseMessage({ claims: quotes.map((quote, at) => ({ page: at + 1, quote, year: null, about: "price", plan: null, rival: null, ownFinding: true })), pages: [] });
  });
  const facts = await readClaims(cost, pages, { locale: { country: "US", language: "en" }, search: "plan pricing", rivals: [], today: new Date("2026-11-22") });
  expect(createMock).toHaveBeenCalledTimes(4);
  expect(new Set(facts.filter((fact) => fact.kind === "top_result").map((fact) => fact.url)).size).toBe(3);
});

it("a full batch is asked for no more than one answer holds, and a long page of a rival still shows its refund and trial", async () => {
  createMock.mockReset().mockResolvedValue(toolUseMessage({ claims: [], pages: [] }));
  const rest = `${"word ".repeat(3000)}All fees are non-refundable. ${"word ".repeat(300)}Try it with a 7-day free trial. ${"word ".repeat(300)}`.trim();
  await readClaims(cost, pages.map((page) => ({ ...page, rest })), { locale: { country: "US", language: "en" }, search: "plan pricing", rivals: [], today: new Date("2026-11-22"), calls: 1 });
  const asked = JSON.stringify(createMock.mock.calls[0]![0]);
  expect(asked).toContain("At most 3 a page");
  // Seven pages are read, three of them no rival's own.
  expect([asked.split("All fees are non-refundable.").length - 1, asked.split("7-day free trial").length - 1]).toEqual([4, 4]);
});

it("research whose every claims call and half is cut off is pending, so no page is written from it", async () => {
  createMock.mockReset().mockResolvedValue(cutOff);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  // Each outside page is held in the ledger, so only the claims calls run.
  const held = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? { ...pages.find((page) => page.url === call.cacheKey)!, links: [] } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  const urls = pages.slice(0, 3).map((page) => page.url);
  const research = await researchMarket(held, { siteId: "site", locale: { country: "US", language: "en" }, domain: "example.com", searches: ["plan pricing"], report: {} as never, rivals: [], today: new Date("2026-11-22"), sources: 2, urls });
  log.mockRestore();
  // Two calls, and the one that held two pages asked again as halves.
  expect([createMock.mock.calls.length, research.facts, research.pending]).toEqual([4, [], true]);
  const short = pack({ type: "how_to", claims: [], questions: [] });
  expect(meetsStandard({ pack: { ...short, missing: missingFrom(short) }, pending: research.pending === true }).pending).toBe(true);
});

it("a list reads the pages of the competitor its question was found won by, in a place it already had", async () => {
  createMock.mockReset().mockImplementation(async () => toolUseMessage({ claims: [], pages: [] }));
  vi.spyOn(console, "log").mockImplementation(() => {});
  const read: string[] = [], paid: string[] = [];
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; costCents?: number; run: () => Promise<unknown> }) => {
    if (call.source === "generate.research.read") read.push(call.cacheKey);
    else if (call.source !== "generate.research.held") paid.push(call.source);
    const payload = call.source === "generate.research.read" ? { ...pages[0]!, url: call.cacheKey, links: [] } : /serp|dataforseo/.test(call.source) ? { organic: [], peopleAlsoAsk: [], relatedSearches: [] } : await call.run();
    return { payload, fresh: true, costCents: 0, storedAt: null };
  } } as unknown as CostContext;
  // One rival more than a list has places for; the winner is the last of them, so it was never read.
  const rivals = Array.from({ length: RESEARCH.options + 1 }, (_, at) => `rival${at}.example`), winner = rivals.at(-1)!;
  const research = async (competitor?: string) => {
    read.length = paid.length = 0;
    const base = opportunity({ targetQuery: "best plan pricing tools" }), evidence = { ...base.evidence, ...(competitor === undefined ? {} : { win: { signal: "prompt", competitor, absent: "" } }) } as typeof base.evidence;
    await researchFor(ledger, { siteId: SITE_ID, site: { domain: "example.com", category: "plan pricing", rivals } as never, report: report(), publishDate: "2026-11-22", o: { ...base, evidence }, type: "listicle", as: "listicle", locale: { country: "US", language: "en" }, writingFor: { category: "plan pricing", synonyms: [], market: null } as never });
    return { rivals: [...new Set(read.map((url) => new URL(url).hostname))].filter((host) => host.startsWith("rival")), paid: [...paid].sort(), calls: createMock.mock.calls.length };
  };
  const without = await research(), calls = without.calls, won = await research(winner);
  expect([without.rivals.length, won.rivals.length]).toEqual([RESEARCH.options, RESEARCH.options]);
  expect([without.rivals.includes(winner), won.rivals[0]]).toEqual([false, winner]);
  expect([won.paid, won.calls - calls]).toEqual([without.paid, calls]);
});

it.each([["acme.app", "Acme", "acme.ai", "acme vs globex", "globex.com"], ["rosas-leeds.co.uk", "Rosa's Bakery", "rosasbakery.com", "rosa's bakery vs hearth bakery", "hearthbakery.co.uk"]])("a comparison by %s reads no other business named %s, unless it lists it (production, 28 Dec: a third option)", async (domain, name, namesake, targetQuery, rival) => {
  createMock.mockReset().mockImplementation(async () => toolUseMessage({ claims: [], pages: [] }));
  const planReason = { research: { urls: [`https://${namesake}/vs/other`, "https://reviews.example/a"] } } as never;
  const hosts = async (rivals: string[]) => {
    const read = new Set<string>(), stored = report();
    const page = (url: string) => (read.add(new URL(url).hostname), { ...pages[0]!, url, links: [] });
    const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? page(call.cacheKey) : /serp|dataforseo/.test(call.source) ? { organic: [], peopleAlsoAsk: [], relatedSearches: [] } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
    if (stored.market.kind !== "unmeasured") stored.market.value.profile = { ...stored.market.value.profile, brandTokens: [name] };
    await researchFor(ledger, { siteId: SITE_ID, site: { domain, category: "", rivals } as never, report: stored, publishDate: "2026-12-28", o: opportunity({ targetQuery, planReason }), type: "listicle", as: "listicle", locale: { country: "GB", language: "en" }, writingFor: { category: "", synonyms: [], market: null } as never });
    return [...read].sort();
  };
  expect([await hosts([rival]), await hosts([rival, namesake])]).toEqual([[rival, "reviews.example"].sort(), [rival, "reviews.example", namesake].sort()]);
  const own = { domain, name }, listed = [{ domain: namesake, name }, { domain: rival }];
  expect([pairedRival(targetQuery, own, listed), pairedRival(`${name} vs ${namesake}`, own, listed), pairedRival(`${name} vs ${name}`, own, listed), pairedRival(`${name} vs unheard`, own, listed)]).toEqual([rival, namesake, namesake, null]);
});
