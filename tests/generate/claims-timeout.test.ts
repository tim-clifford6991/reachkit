// A claims call that times out or is cut off costs the page none of its top results: they are dealt across calls and the call is tried again in halves.
import "./env";
import { expect, it, vi } from "vitest";
import type { CostContext } from "../../src/lib/costs";
import { toolUseMessage } from "../llm/fixtures";
import { RESEARCH } from "../../src/lib/config/constants";
import { opportunity, report, SITE_ID } from "./fixtures";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));
// A rival's home page links its prices, so its own pages are found without a network.
const site = vi.hoisted(() => ({ links: '<a href="/pricing">Pricing</a>', sitemap: null as string | null }));
vi.mock("../../src/lib/generate/pipeline/read-page", async (actual) => ({ ...(await actual<object>()), fetchBody: async (url: string) => (/\.(?:xml|txt)$/.test(url) ? (site.sitemap === null ? null : { url, html: site.sitemap, readAt: new Date() }) : { url, html: site.links, readAt: new Date() }) }));
// The sources a question is answered from are found before it is researched.
const found = vi.hoisted(() => ({ urls: [] as string[], real: false }));
vi.mock("../../src/lib/generate/pipeline/find", async (original) => ({ findSources: async (c: CostContext, a: { question: string }) => found.real ? (await original<typeof import("../../src/lib/generate/pipeline/find")>()).findSources(c, a as never) : ({ question: a.question, sources: found.urls.map((url) => ({ url, title: "", owner: url, standing: "owns" })), enough: true }) }));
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
  // Seven pages are read: a rival's own for its offer and terms, any other whole.
  expect([asked.split("All fees are non-refundable.").length - 1, asked.split("7-day free trial").length - 1]).toEqual([7, 7]);
});

it("research whose every claims call and half is cut off is pending, so no page is written from it", async () => {
  createMock.mockReset().mockResolvedValue(cutOff);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  // Each outside page is held in the ledger, so only the claims calls run.
  const held = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? { ...pages.find((page) => page.url === call.cacheKey)!, links: [] } : /serp|dataforseo/.test(call.source) ? { organic: [] } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  const urls = pages.slice(0, 3).map((page) => page.url);
  const research = await researchMarket(held, { siteId: "site", locale: { country: "US", language: "en" }, domain: "example.com", searches: ["plan pricing"], rivals: [], today: new Date("2026-11-22"), found: { sources: urls.map((url) => ({ url, title: "", owner: url, standing: "owns" as const })) } });
  log.mockRestore();
  // Two calls, and the one that held two pages asked again as halves.
  expect([createMock.mock.calls.length, research.facts, research.pending]).toEqual([4, [], true]);
});

it("a list reads the pages of the competitor its question was found won by, in a place it already had", async () => {
  createMock.mockReset().mockImplementation(async () => toolUseMessage({ claims: [], pages: [] }));
  vi.spyOn(console, "log").mockImplementation(() => {});
  const read: string[] = [], paid: string[] = [];
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; costCents?: number; run: () => Promise<unknown> }) => {
    if (call.source === "generate.research.read") read.push(call.cacheKey);
    else paid.push(call.source);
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
  const organic = [`https://${namesake}/vs/other`, "https://reviews.example/a"].map((url, at) => ({ url, title: "", position: at + 1, domain: new URL(url).hostname }));
  const hosts = async (rivals: string[]) => {
    const read = new Set<string>(), stored = report();
    const page = (url: string) => (read.add(new URL(url).hostname), { ...pages[0]!, url, links: [] });
    const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? page(call.cacheKey) : /serp|dataforseo/.test(call.source) ? [{ organic, aiOverview: { present: false }, peopleAlsoAsk: [], relatedSearches: [] }] : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
    if (stored.market.kind !== "unmeasured") stored.market.value.profile = { ...stored.market.value.profile, brandTokens: [name] };
    await researchFor(ledger, { siteId: SITE_ID, site: { domain, category: "", rivals } as never, report: stored, publishDate: "2026-12-28", o: opportunity({ targetQuery }), type: "listicle", as: "listicle", locale: { country: "GB", language: "en" }, writingFor: { category: "", synonyms: [], market: null } as never });
    return [...read].sort();
  };
  expect([await hosts([rival]), await hosts([rival, namesake])]).toEqual([[rival, "reviews.example"].sort(), [rival, "reviews.example", namesake].sort()]);
  const own = { domain, name }, listed = [{ domain: namesake, name }, { domain: rival }];
  expect([pairedRival(targetQuery, own, listed), pairedRival(`${name} vs ${namesake}`, own, listed), pairedRival(`${name} vs ${name}`, own, listed), pairedRival(`${name} vs unheard`, own, listed)]).toEqual([rival, namesake, namesake, null]);
});

it.each([
  ["acme vs globex", "an agency with no product page", ["/blog", "/product-led-content", "/careers"], ["/product-led-content", "/services/web-design", "/services/plan-pricing-advice", "/services/print", "/about"], ["/", "/about", "/services/plan-pricing-advice", "/services/web-design"]],
  ["acme vs globex", "a bakery's shop", ["/collections/bread", "/pages/about-us", "/pages/product-recall"], [], ["/", "/collections/bread", "/pages/about-us"]],
  ["acme vs globex", "a software site", ["/solutions/agencies", "/features", "/pricing", "/about"], ["/features/reports"], ["/", "/features", "/pricing"]],
  ["globex alternatives", "an agency with no product page", ["/blog", "/product-led-content"], ["/services/web-design", "/services/plan-advice", "/about"], ["/services/plan-advice"]],
  ["globex alternatives", "a plumber with no services page", ["/boiler-repair", "/about"], [], ["/"]],
  ["best plan pricing tools", "a software site", ["/solutions/agencies", "/features", "/pricing", "/about"], ["/features/reports"], ["/features", "/pricing"]],
])("\"%s\" reads the main pages of %s (production, 1 Jan: one wrong page)", async (targetQuery, _, links, sitemap, reads) => {
  Object.assign(site, { links: links.map((path) => `<a href="${path}">Read</a>`).join(""), sitemap: `<urlset>${sitemap.map((path) => `<loc>https://globex.example${path}</loc>`).join("")}</urlset>` });
  createMock.mockReset().mockImplementation(async () => toolUseMessage({ claims: [], pages: [] }));
  const read = new Set<string>();
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? (read.add(call.cacheKey), { ...pages[0]!, url: call.cacheKey, links: [] }) : /serp|dataforseo/.test(call.source) ? { organic: [], peopleAlsoAsk: [], relatedSearches: [] } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  await researchFor(ledger, { siteId: SITE_ID, site: { domain: "acme.example", category: "plan pricing", rivals: ["globex.example"] } as never, report: report(), publishDate: "2027-01-01", o: opportunity({ targetQuery }), type: "listicle", as: "listicle", locale: { country: "US", language: "en" }, writingFor: { category: "plan pricing", synonyms: [], market: null } as never });
  expect([...read].filter((url) => new URL(url).hostname === "globex.example").map((url) => new URL(url).pathname).sort()).toEqual(reads);
});

it.each([
  // The vendor took too long to take the search, and the write's own ask has no time to wait for a new one.
  ["http_timeout", undefined, { lost: true }],
  ["deadline", undefined, { lost: true }],
  ["deadline", "task-1", { pending: true }],
])("a search that ends in %s (task %s) is never a judgement of the sources", async (vendorFailure, taskId, ends) => {
  found.real = true;
  createMock.mockReset().mockImplementation(async (request: { tools: { name: string }[] }) => toolUseMessage(/search/.test(request.tools[0]!.name) ? { searches: [{ fact: "a price", owner: "Globex", search: "site: globex.example price" }] } : { pages: [], wider: null }));
  const failing = { ...cost, recordFetch: async (call: { source: string; run: () => Promise<unknown> }) => ({ payload: /serp/.test(call.source) ? { vendorFailure, endpoint: call.source, billed: false, ...(taskId === undefined ? {} : { taskId }) } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  const research = await researchFor(failing, { siteId: SITE_ID, site: { domain: "example.com", category: "plan pricing", rivals: [], market: { brief: { industry: [{ name: "Food Standards Agency", domain: "food.gov.uk", sets: "allergen rules" }] } } } as never, report: report(), publishDate: "2026-11-22", o: opportunity({ targetQuery: "what does plan pricing cost" }), type: "qa", as: "qa", locale: { country: "US", language: "en" }, writingFor: { category: "plan pricing", synonyms: [], market: null } as never }).finally(() => void (found.real = false));
  expect(research).toMatchObject(ends);
  expect(research.unsupported).toBeUndefined();
  expect(createMock.mock.calls[0]![0].messages[0].content).toContain("food.gov.uk");
  // Only the searches were named: nothing was judged and no wider question was asked for.
  expect(createMock).toHaveBeenCalledTimes(1);
});

it.each([["plan pricing", "what does plan pricing cost"], ["bakery", "sourdough bakery in leeds"]])("an empty results page for a %s is bought once, and its topic is lost for the day, never pending", async (category, targetQuery) => {
  createMock.mockReset().mockResolvedValue(toolUseMessage({ searches: [] }));
  const bought: string[] = [], rows = new Map<string, unknown>();
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; emptyHolds?: true; run: () => Promise<unknown> }) => { const serp = /serp/.test(call.source), key = call.source + call.cacheKey; if (!rows.has(key) || (serp && call.emptyHolds !== true)) { if (serp) bought.push(key); rows.set(key, serp ? [] : await call.run()); } return { payload: rows.get(key), fresh: true, costCents: 0, storedAt: null }; } } as unknown as CostContext;
  found.real = true;
  const ask = () => researchFor(ledger, { siteId: SITE_ID, site: { domain: "example.com", category, rivals: [] } as never, report: report(), publishDate: "2027-01-02", o: opportunity({ targetQuery }), type: "qa", as: "qa", locale: { country: "GB", language: "en" }, writingFor: { category, synonyms: [], market: null } as never });
  const ends = [await ask(), await ask()].map(({ lost, pending, unsupported }) => [lost, pending, unsupported]);
  expect([ends, bought.length, (found.real = false)]).toEqual([Array(2).fill([true, undefined, undefined]), 1, false]);
});

it.each([["lost", false, { lost: true }], ["read, and hold nothing", true, { unsupported: true }]])("with one of two claims calls %s, a page short of owners is judged only on what was read", async (_, answers, ends) => {
  // Three sources over two calls: what one of them says is read, and the other fails outright.
  createMock.mockReset().mockImplementation(async (request: { messages: { content: string }[] }) => {
    const asked = request.messages[0]!.content;
    if (!asked.includes(said(0)) && !answers) throw new Error("unavailable");
    return toolUseMessage({ claims: asked.includes(said(0)) ? [{ page: 1, quote: said(0), year: null, about: "other", plan: null, rival: null, ownFinding: true }] : [], pages: [] });
  });
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? { ...pages.find((page) => page.url === call.cacheKey)!, links: [] } : /serp|dataforseo/.test(call.source) ? { organic: [] } : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  const urls = pages.slice(0, 3).map((page) => page.url);
  const research = await researchMarket(ledger, { siteId: "site", locale: { country: "US", language: "en" }, domain: "example.com", searches: ["plan pricing"], rivals: [], today: new Date("2026-11-22"), found: { sources: urls.map((url) => ({ url, title: "", owner: url, standing: "owns" as const })) } });
  expect({ lost: research.lost, unsupported: research.unsupported, pending: research.pending }).toEqual({ lost: undefined, unsupported: undefined, pending: undefined, ...ends });
  expect(research.facts.length).toBe(1);
});

it.each([
  ["a paper and its copy", [["owns", null, true], ["owns", 1, false]], 2, ["site2.example", "site3.example"], []],
  ["two studies on one subject", [["owns", null, false], ["owns", null, false]], 1, ["site1.example", "site2.example"], []],
  ["two studies one roundup retells", [["repeats", null, true], ["owns", 1, false], ["owns", 1, false]], 1, ["site2.example", "site3.example"], []],
  ["the fact's owner and a checker, both at the week's limit", [["owns", null, false], ["checked", null, false]], 2, ["site1.example", "site3.example"], ["site1.example", "site2.example"]],
] as const)("%s: the search goes on until two works answer (production, 1 Jan: one paper counted twice)", async (_, first, rounds, kept, capped) => {
  const { findSources } = await vi.importActual<typeof import("../../src/lib/generate/pipeline/find")>("../../src/lib/generate/pipeline/find");
  vi.spyOn(console, "log").mockImplementation(() => {});
  let judged = 0;
  const verdict = (page: number, [standing, sameAs, copy]: readonly [string, number | null, boolean]) => ({ page, owner: `Owner ${page}`, standing, answers: true, sameAs, copy });
  createMock.mockReset().mockImplementation(async (request: { tools: { name: string }[] }) => toolUseMessage(/search/.test(request.tools[0]!.name) ? { searches: [] } : { pages: judged++ === 0 ? first.map((each, at) => verdict(at + 1, each)) : [verdict(first.length + 1, ["owns", null, false])] }));
  const organic = () => (judged === 0 ? first.map((_, at) => `site${at + 1}.example`) : [`site${first.length + 1}.example`]).map((domain, at) => ({ url: `https://${domain}/a`, title: "", position: at + 1, domain }));
  const ledger = { ...cost, recordFetch: async (call: { source: string; cacheKey: string; run: () => Promise<unknown> }) => ({ payload: call.source === "generate.research.read" ? { ...pages[0]!, url: call.cacheKey, links: [] } : /serp/.test(call.source) ? [{ organic: organic(), aiOverview: { present: false }, peopleAlsoAsk: [], relatedSearches: [] }] : await call.run(), fresh: true, costCents: 0, storedAt: null }) } as unknown as CostContext;
  const sources = await findSources(ledger, { siteId: SITE_ID, topic: "t", question: "how to descale a boiler", locale: { country: "GB", language: "en" }, market: { category: "plumbing", market: null }, industry: [], own: "example.com", rivals: [], capped: new Set<string>(capped), need: 2, free: async () => false, taken: async () => [], waitMs: 0 });
  expect([judged, "sources" in sources && sources.sources.map((source) => new URL(source.url).hostname)]).toEqual([rounds, kept]);
});
