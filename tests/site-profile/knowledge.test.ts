// tests/site-profile/knowledge.test.ts — issue 1133, SPEC §0 "Knowledge
// base" and §5 (2026-09-29).
//
// What a founder is owed: what ReachKit says it knows about their business
// was on one of their pages, with that page named — or they said it
// themselves — and a price nobody published never becomes one.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { fakeDb } from "../publish/harness";
import type { PageReading } from "../../src/lib/site-profile/knowledge/types";

applyEnvFixture();

const { llmMock } = vi.hoisted(() => ({ llmMock: vi.fn() }));
vi.mock("@/lib/llm", () => ({ llm: llmMock }));
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { INFERENCE_MAX_OUTPUT_TOKENS, KNOWLEDGE_BASE, PROFILE_PROMPT_CAPS } = await import("../../src/lib/config/constants");
const { PAGE_READING_SCHEMA, readKnowledge, readablePages } = await import("../../src/lib/site-profile/knowledge/extract");
const { knowledgeBase } = await import("../../src/lib/site-profile/knowledge/merge");
const { isBuyerQuestion, isSpecificAudience } = await import("../../src/lib/site-profile/knowledge/clean");
const { NO_KNOWLEDGE, founderAnswers } = await import("../../src/lib/site-profile/knowledge/types");
const { promptProfile } = await import("../../src/lib/generate/voice/profile-block");
const { textRowOf } = await import("../../src/lib/measure/text-store");
const { buildKnowledge } = await import("../../src/lib/site-profile/knowledge/build");
const { canReread, refreshKnowledge } = await import("../../src/lib/site-profile/knowledge/refresh");
const { lapsedOffers } = await import("../../src/lib/generate/voice/lapsed");
const { confirmedForWriting } = await import("../../src/lib/generate/voice/confirmed");
const { allowedFacts, readAllFacts, recordedRead } = await import("../../src/lib/generate/pipeline/grounding");

const AT = new Date("2026-10-03T09:00:00.000Z");
const EMPTY: PageReading = {
  offerings: [],
  audience: [],
  problems: [],
  differentiators: [],
  proof: [],
  questions: [],
  integrations: [],
  places: [],
};

const PRICING = {
  url: "https://example.com/pricing",
  text: `${"One plan for a small business that wants pages written for it every day. ".repeat(4)}\nReachKit is €49 a month.`,
};

function cost(capped = false) {
  return { capHit: () => capped } as never;
}

function answers(byUrl: Record<string, Partial<PageReading>>) {
  llmMock.mockImplementation(async (_c: unknown, call: { input: { page: { url: string } } }) => ({
    kind: "measured",
    value: { ...EMPTY, ...byUrl[call.input.page.url] },
    at: AT,
  }));
}

beforeEach(() => {
  llmMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("the read is bounded, whatever the site's size (issue 1314)", () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      url: `https://example.com/docs/page-${i}`,
      text: `Page ${i} of the handbook says something of its own about setting the product up. `.repeat(90),
    }));

  it("asks about at most twenty pages of a site of a hundred", async () => {
    answers({});
    const read = await readKnowledge(cost(), { domain: "example.com", pages: many(100), previous: NO_KNOWLEDGE, now: AT });
    const asked = llmMock.mock.calls.map((call) => (call[1] as { input: { page: { url: string } } }).input.page.url);
    expect(asked.length).toBeLessThanOrEqual(KNOWLEDGE_BASE.MAX_PAGES);
    expect(read.knowledge.pages.length).toBe(asked.length);
  });

  it("starts no call the budget does not hold in full, a failed call counted at its bill, and reads every page where there is room", async () => {
    // Each page's most: 2,000 tokens in and the call site's whole allowance back.
    const worst = (8000 / 4) * 1e-4 + INFERENCE_MAX_OUTPUT_TOKENS["site-knowledge"] * 5e-4;
    const billed = async (costCents: number) => {
      llmMock.mockImplementation(async (c: { recordFetch: (call: object) => Promise<unknown> }) => (await c.recordFetch({}), { kind: "unmeasured", reason: "undeterminable", at: AT }));
      const purse = { capHit: () => false, recordFetch: async () => ({ payload: null, fresh: true, costCents, storedAt: null }) } as never;
      return readKnowledge(purse, { domain: "example.com", pages: many(100), previous: NO_KNOWLEDGE, now: AT });
    };
    expect(await billed(worst)).toMatchObject({ asked: Math.floor(KNOWLEDGE_BASE.BUDGET_C / worst), stoppedBy: "budget" });
    expect(await billed(0.6)).toMatchObject({ asked: KNOWLEDGE_BASE.MAX_PAGES, stoppedBy: "complete" });
  });
});

describe("a page's own questions are its buyers' questions (issue 1314)", () => {
  const FAQ = {
    url: "https://example.com/faq",
    text: "Answers to what our customers ask before they book a repair with us, at home or at work. ".repeat(4),
    questions: ["Is your team licensed and insured?", "Does it cost to get a diagnosis?", "FAQ"],
  };

  it("keeps the questions the page's markup asks, ahead of what the model read, once each", async () => {
    answers({ [FAQ.url]: { questions: ["Does it cost to get a diagnosis?", "Do you work on weekends?"] } });
    const read = await readKnowledge(cost(), { domain: "example.com", pages: [FAQ], previous: NO_KNOWLEDGE, now: AT });
    expect(read.knowledge.pages[0]!.reading.questions).toEqual([
      "Is your team licensed and insured?",
      "Does it cost to get a diagnosis?",
      "Do you work on weekends?",
    ]);
  });

  it("adds them to a page read before the rule, without asking about it again", async () => {
    answers({});
    const first = await readKnowledge(cost(), { domain: "example.com", pages: [{ url: FAQ.url, text: FAQ.text }], previous: NO_KNOWLEDGE, now: AT });
    expect(first.knowledge.pages[0]!.reading.questions).toEqual([]);
    llmMock.mockClear();
    const second = await readKnowledge(cost(), { domain: "example.com", pages: [FAQ], previous: first.knowledge, now: AT });
    expect(llmMock).not.toHaveBeenCalled();
    expect(second.knowledge.pages[0]!.reading.questions).toHaveLength(2);
  });
});

describe("only what a page says is kept, with the page it was read from", () => {
  it("keeps a price the page carries and drops one it does not", async () => {
    answers({
      [PRICING.url]: {
        offerings: [{ name: "ReachKit", features: [], prices: ["€49 a month", "€490 a year"], uses: [] }],
        proof: ["Customers grew traffic by 300%"],
      },
    });
    const read = await readKnowledge(cost(), { domain: "example.com", pages: [PRICING], previous: NO_KNOWLEDGE, now: AT });
    const base = knowledgeBase({ stored: read.knowledge, answers: {} });

    expect(base.offerings).toEqual([
      { name: "ReachKit", features: [], prices: ["€49 a month"], uses: [], source: { kind: "page", url: PRICING.url } },
    ]);
    expect(base.proof).toEqual([]);
  });

  it("a page with more features than the cap keeps its first ones instead of failing whole", () => {
    const many = Array.from({ length: KNOWLEDGE_BASE.PAGE_ITEMS + 4 }, (_, i) => `feature ${i}`);
    const read = PAGE_READING_SCHEMA.parse({ ...EMPTY, offerings: [{ name: "ReachKit", features: many, prices: [], uses: [] }] });
    expect(read.offerings[0]?.features).toEqual(many.slice(0, KNOWLEDGE_BASE.PAGE_ITEMS));
  });

  it("a legal page is never asked about", async () => {
    answers({});
    const privacy = { url: "https://example.com/privacy", text: PRICING.text };
    await readKnowledge(cost(), { domain: "example.com", pages: [privacy], previous: NO_KNOWLEDGE, now: AT });
    expect(llmMock).not.toHaveBeenCalled();
  });

  it("a line the site repeats on three pages is not sent to any call", () => {
    const footer = "Start free today and cancel whenever you like, no card needed.";
    const pages = ["a", "b", "c"].map((name) => ({
      url: `https://example.com/${name}`,
      text: `${`Page ${name} says something of its own about the business here. `.repeat(5)}\n${footer}`,
    }));
    for (const page of readablePages(pages)) expect(page.text).not.toContain(footer);
  });

  it("a page that has not changed is not asked about again", async () => {
    answers({ [PRICING.url]: { audience: ["Small businesses"] } });
    const first = await readKnowledge(cost(), { domain: "example.com", pages: [PRICING], previous: NO_KNOWLEDGE, now: AT });
    llmMock.mockClear();

    const second = await readKnowledge(cost(), { domain: "example.com", pages: [PRICING], previous: first.knowledge, now: AT });

    expect(llmMock).not.toHaveBeenCalled();
    expect(second.reused).toBe(1);
    expect(second.knowledge.pages).toEqual(first.knowledge.pages);
  });

  it("a changed page whose call fails keeps its offerings, less a price it no longer shows; a removed page goes", async () => {
    answers({ [PRICING.url]: { offerings: [{ name: "ReachKit", features: ["Daily pages"], prices: ["€49 a month"], uses: [] }] } });
    const pages = [PRICING, { ...PRICING, url: "https://example.com/old" }];
    const first = await readKnowledge(cost(), { domain: "example.com", pages, previous: NO_KNOWLEDGE, now: AT });
    llmMock.mockResolvedValue({ kind: "unmeasured", reason: "timeout" });
    const changed = { ...PRICING, text: PRICING.text.replace("€49", "€59") };
    const { knowledge } = await readKnowledge(cost(), { domain: "example.com", pages: [changed], previous: first.knowledge, now: AT });
    expect(knowledge.pages.map((page) => [page.url, page.reading.offerings])).toEqual([[PRICING.url, [{ name: "ReachKit", features: ["Daily pages"], prices: [], uses: [] }]]]);
  });

  it("a pass out of money asks nothing and says so", async () => {
    const read = await readKnowledge(cost(true), { domain: "example.com", pages: [PRICING], previous: NO_KNOWLEDGE, now: AT });
    expect(llmMock).not.toHaveBeenCalled();
    expect(read.stoppedBy).toBe("cap");
  });
});

describe("a founder's answer is a fact from the founder", () => {
  const stored = {
    pages: [{ url: PRICING.url, hash: "h", reading: { ...EMPTY, audience: ["Small businesses"] } }],
    readAt: AT.toISOString(),
    demoPhrases: [],
  };

  it("leads its list, marked as theirs, ahead of what a page said", () => {
    const base = knowledgeBase({ stored, answers: { buyers: "Founders with no marketing team", byline: "Ada · Founder" } });
    expect(base.audience).toEqual([
      { text: "Founders with no marketing team", source: { kind: "founder" } },
      { text: "Small businesses", source: { kind: "page", url: PRICING.url } },
    ]);
    expect(base.byline).toBe("Ada · Founder");
  });

  it("reaches the writer's profile, and the whole block stays inside its cap", () => {
    const long = "A sentence about what the business does for the people it serves, in full. ";
    const many = Array.from({ length: KNOWLEDGE_BASE.PAGE_ITEMS }, (_, i) => `${long}${i} ${long}`);
    const base = knowledgeBase({
      stored: {
        pages: Array.from({ length: 6 }, (_, p) => ({
          url: `https://example.com/p${p}`,
          hash: "h",
          reading: {
            ...EMPTY,
            problems: many.map((text) => `${p} ${text}`),
            questions: many.map((text) => `${p} ${text}`),
            proof: many.map((text) => `${p} ${text}`),
          },
        })),
        readAt: AT.toISOString(),
        demoPhrases: [],
      },
      answers: { result: "A bakery went from 0 to 40 orders a week" },
    });

    const profile = promptProfile(null, base);
    const carried = JSON.stringify(profile?.knowledge);

    expect(profile?.knowledge?.proof[0]).toEqual({ text: "A bakery went from 0 to 40 orders a week", from: "founder" });
    expect(carried.length).toBeGreaterThan(1200);
    const text = [
      ...(profile?.knowledge?.problems ?? []),
      ...(profile?.knowledge?.questions ?? []),
      ...(profile?.knowledge?.proof ?? []),
    ].reduce((total, item) => total + item.text.length + item.from.length, 0);
    expect(text).toBeLessThanOrEqual(PROFILE_PROMPT_CAPS.blockChars);
  });

  it("a site with nothing read and nothing said has no profile at all", () => {
    expect(promptProfile(null, knowledgeBase({ stored: NO_KNOWLEDGE, answers: {} }))).toBeNull();
  });

  it("an emptied answer is no answer, and a sixth question is not stored", () => {
    expect(founderAnswers({ buyers: "  ", edge: " We answer the phone. ", other: "x" })).toEqual({
      edge: "We answer the phone.",
    });
  });
});

// SPEC §5 (owner D65 of 2026-10-07, issue 1303): the two rules hold for any
// business, in the languages its pages are written in.
describe("D65 — a heading is not a buyer's question, and \"businesses\" is not an audience", () => {
  it("keeps a question a buyer asks and drops a heading, a label and a heading the model gave a question mark", () => {
    const page = "Why you should care\nHow much does a boiler service cost?\nWhat to do next\nWas kostet eine Zahnreinigung?";
    expect(isBuyerQuestion("How much does a boiler service cost?", page)).toBe(true);
    expect(isBuyerQuestion("Was kostet eine Zahnreinigung?", page)).toBe(true);
    expect(isBuyerQuestion("Why you should care", page)).toBe(false);
    expect(isBuyerQuestion("What to do next?", page)).toBe(false);
    expect(isBuyerQuestion("Why us?")).toBe(false);
  });

  it("keeps an audience that names a kind of customer and drops a word for anybody", () => {
    for (const anybody of ["Businesses", "Companies of all sizes", "Customers and users", "Unternehmen", "Kunden jeder Größe"]) {
      expect(isSpecificAudience(anybody), anybody).toBe(false);
    }
    for (const somebody of ["Small businesses", "Dental practices", "UK law firms", "Shopify stores", "Handwerksbetriebe", "Homeowners"]) {
      expect(isSpecificAudience(somebody), somebody).toBe(true);
    }
  });

  it("cleans a page stored before the rule, and never judges the founder's own answer", () => {
    const stored = {
      pages: [{ url: PRICING.url, hash: "h", reading: { ...EMPTY, audience: ["Businesses", "Independent plumbers"], questions: ["What to do next", "Do you charge a call-out fee?"] } }],
      readAt: AT.toISOString(),
      demoPhrases: [],
    };
    const base = knowledgeBase({ stored, answers: { buyers: "Companies", asked: "Whether we work weekends" } });
    expect(base.audience.map((item) => item.text)).toEqual(["Companies", "Independent plumbers"]);
    expect(base.questions.map((item) => item.text)).toEqual(["Whether we work weekends", "Do you charge a call-out fee?"]);
  });
});

describe("before a day's page is written, the facts are the site's own today", () => {
  const HOME = "https://example.com/", OFFER = "https://example.com/pricing", MONDAY = "2026-12-28T05:41:00.000Z";
  const FREE_SCAN = "Every new customer starts with a free scan of 20 pages.", FREE_PAGE = "Every new customer starts with a free page of 600 words.";
  const html = (offer: string) => `<html><head><title>${offer}</title></head><body><main><h1>Offer</h1><p>${offer}</p>${Array.from({ length: 6 }, (_, i) => `<p>The team writes page ${i} of the plan for each small business it serves.</p>`).join("")}</main></body></html>`;
  const HOME_HTML = html("The company has answered its customers by phone since 1998.");
  let live: Record<string, { status?: number; html: string } | null>;

  const keep = (url: string, body: string, readAt: string) => {
    const id = `fetch-${db.rows("fetches").length}`, payload = { url, status: 200, html: body, bytes: body.length, readAt };
    db.rows("fetches").push({ id, scan_id: "scan-1", source: "egress.safeFetch", cache_key: url, created_at: readAt });
    db.rows("fetch_text").push({ fetch_id: id, ...textRowOf("egress.safeFetch", payload) });
  };
  const cost = { capHit: () => false, recordFetch: async (call: { cacheKey: string; run: () => Promise<{ html: string; readAt: string }> }) => {
    const payload = await call.run();
    keep(call.cacheKey, payload.html, payload.readAt);
    return { payload, fresh: true, costCents: 0, storedAt: null };
  } } as never;
  const ports = {
    readRobots: async () => ({ ok: false as const, reason: "none" }),
    fetchDocument: async (url: string) => {
      const page = live[url], readAt = new Date();
      return page == null ? { ok: false as const, reason: "timeout" as const, url, readAt } : { ok: true as const, status: page.status ?? 200, url, html: page.html, bytes: page.html.length, readAt, headers: {} };
    },
  };
  const refresh = () => refreshKnowledge(cost, { siteId: "site-1", domain: "example.com" }, ports as never);
  /** Everything the writer and the claim check are handed about the business. */
  const handed = async () => {
    const said = await confirmedForWriting({ siteId: "site-1", domain: "example.com" });
    return JSON.stringify([said.profile, allowedFacts(await readAllFacts({ siteId: "site-1" }), said.factsOff)]);
  };

  beforeEach(async () => {
    db.reset();
    for (const table of ["fetches", "fetch_text"]) db.seed(table, []);
    live = { [HOME]: { html: HOME_HTML }, [OFFER]: { html: html(FREE_SCAN) } };
    // The read says back the offers of the text they were given.
    llmMock.mockImplementation(async (_c: unknown, call: { input: { page: { text: string } } }) => {
      const text = call.input.page.text, offers = [FREE_SCAN, FREE_PAGE].filter((offer) => text.includes(offer));
      const value = { ...EMPTY, proof: offers, differentiators: offers.map((offer) => ({ rival: null, text: offer })) };
      return { kind: "measured", value, at: AT };
    });
    db.seed("sites", [{ id: "site-1", domain: "example.com", country: "US", language: "en" }]);
    db.seed("scans", [{ id: "scan-1", site_id: "site-1", domain: "example.com", tier: "weekly", created_at: MONDAY }]);
    const row = (url: string, title: string) => ({ url, title, h1: "Offer", purpose: "product" });
    db.seed("site_profiles", [{ domain: "example.com", site_name: "Example", products: [FREE_SCAN], claims: [FREE_SCAN], voice: null, inventory: [row(HOME, "Home"), row(OFFER, FREE_SCAN)], pages_read: 2, refreshed_at: MONDAY }]);
    keep(HOME, HOME_HTML, MONDAY);
    keep(OFFER, html(FREE_SCAN), MONDAY);
    await buildKnowledge(cost, { siteId: "site-1", domain: "example.com" });
    llmMock.mockClear();
  });

  it("an unchanged site makes no model call and stores no read", async () => {
    await refresh();
    expect([llmMock.mock.calls.length, db.rows("fetches").length, db.rows("site_profiles")[0]!.refreshed_at === MONDAY]).toEqual([0, 2, false]);
  });

  it("a changed offer replaces the stored one, that page alone read again", async () => {
    expect(await handed()).toContain(FREE_SCAN);
    live[OFFER] = { html: html(FREE_PAGE) };
    const untouched = () => structuredClone([db.rows("sites"), db.rows("scans")]), was = untouched();
    await refresh();
    expect(untouched()).toEqual(was);
    const after = await handed();
    expect([after.includes(FREE_PAGE), after.includes("free scan"), JSON.stringify(db.rows("site_profiles")).includes("free scan")]).toEqual([true, false, false]);
    expect(llmMock.mock.calls.map(([, call]) => [call.site, call.input.page?.url])).toEqual([["site-knowledge", OFFER]]);
    await refresh();
    expect(llmMock).toHaveBeenCalledTimes(1);
  });

  it.each([["does not answer", null], ["answers with an error", { status: 503, html: html("Back soon.") }], ["is gone", { status: 404, html: html("Not found.") }], ["is an empty shell", { html: "<html><body><div id=\"root\"></div></body></html>" }]])("a page that %s keeps its facts", async (_name, answer) => {
    const before = await handed();
    live[OFFER] = answer;
    await refresh();
    expect([await handed(), llmMock.mock.calls.length]).toEqual([before, 0]);
  });

  it("the button is drawn where a press finds a page, and never for a site only a browser can draw", async () => {
    const button = () => canReread({ siteId: "site-1", domain: "example.com" });
    expect(await button()).toBe(true);
    for (const row of db.rows("fetch_text")) row.text = "";
    expect(await button()).toBe(false);
  });

  it("what the customer removed, switched off or wrote stays theirs", async () => {
    db.seed("site_profile_edits", [{ site_id: "site-1", removed: { products: [FREE_PAGE], claims: [FREE_PAGE] }, added: { products: ["Site audits"] }, job: "Writes pages", seen: {}, facts_off: [FREE_PAGE], answers: { buyers: "Dental practices" } }]);
    live[OFFER] = { html: html(FREE_PAGE) };
    await refresh();
    const { profile, factsOff } = await confirmedForWriting({ siteId: "site-1", domain: "example.com" });
    expect([profile?.products, profile?.promises, profile?.job, profile?.knowledge?.audience[0]?.text]).toEqual([["Site audits"], [], "Writes pages", "Dental practices"]);
    expect(allowedFacts(await readAllFacts({ siteId: "site-1" }), factsOff).some((sourced) => sourced.fact.passage.includes("free page"))).toBe(false);
  });

  it("a service removed in Settings is in neither list the writer gets, and nothing else moves", async () => {
    const offering = (name: string) => ({ name, features: [`${name} at home`], prices: [], uses: [] });
    const stored = { pages: [{ url: OFFER, hash: "h", reading: { ...EMPTY, offerings: [offering("Boiler Service"), offering("Drain cleaning")] } }], readAt: MONDAY, demoPhrases: [] };
    Object.assign(db.rows("site_profiles")[0]!, { products: ["Boiler service", "Drain cleaning"], knowledge: stored });
    const lists = async (removed: object) => {
      db.seed("site_profile_edits", [{ site_id: "site-1", removed, added: {}, job: null, seen: {}, facts_off: [], answers: {} }]);
      const { profile } = await confirmedForWriting({ siteId: "site-1", domain: "example.com" });
      return [profile?.products, profile?.knowledge?.offerings.map((each) => each.name)];
    };
    expect(await lists({ products: [" boiler service"] })).toEqual([["Drain cleaning"], ["Drain cleaning"]]);
    expect(await lists({})).toEqual([["Boiler service", "Drain cleaning"], ["Boiler Service", "Drain cleaning"]]);
    expect(knowledgeBase({ stored, answers: {}, removed: [] })).toEqual(knowledgeBase({ stored, answers: {} }));
  });

  it.each([["decisions", "site_profile_edits"], ["knowledge", "site_profiles"]])("the %s unread, nothing is handed to the writer", async (_what, table) => {
    db.unreadable.add(table);
    await expect(handed()).rejects.toThrow(`stubbed read failure: ${table}`);
    if (table === "site_profile_edits") await expect(recordedRead("site-1", { passage: FREE_SCAN, url: OFFER })).rejects.toThrow(table);
  });

  it("one stored page of another shape is dropped alone, and the next build asks about that page only", async () => {
    const row = db.rows("site_profiles")[0]!, stored = row.knowledge as { pages: { url: string }[] }, warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    row.knowledge = { ...stored, pages: stored.pages.map((page) => (page.url === HOME ? { ...page, reading: "old" } : page)) };
    expect(await handed()).toContain(FREE_SCAN);
    expect(warned.mock.calls).toEqual([[JSON.stringify({ event: "stored_knowledge_dropped", pages: [HOME], kept: 1 })]]);
    await buildKnowledge(cost, { siteId: "site-1", domain: "example.com" });
    expect(llmMock.mock.calls.map(([, call]) => call.input.page.url)).toEqual([HOME]);
  });

  it.each([
    ["a scan once given away", "ReachKit free scan: see where you stand", "Your scan and first page are free", "A free trial of seven days"],
    ["a plumber's old check", "Free boiler check", "Book the free boiler check", "Free parking"],
    ["a German bakery's tasting", "Kostenlose Verkostung", "Kommen Sie zur kostenlosen Verkostung", "Gratis Parkplätze"],
  ])("a free offer only a side page names may be over, one the home page, the prices or the owner names is not: %s", (_, name, line, other) => {
    const offering = (offer: string) => ({ name: offer, features: [], prices: [], uses: [] });
    const pageOf = (url: string, offers: string[]) => ({ url, hash: url, reading: { ...EMPTY, offerings: offers.map(offering) } });
    const over = (home: string[], prices: string[] = [], said: unknown = {}) => lapsedOffers({ pages: [pageOf(HOME, home), pageOf("https://example.com/pricing", prices), pageOf("https://example.com/tools", [name])], readAt: MONDAY, demoPhrases: [] } as never, said);
    const [offer, ...more] = over([other]);
    expect([more.length, offer!.test(line), offer!.test(other)]).toEqual([0, true, false]);
    for (const stands of [over([name]), over([], [name]), over([], [], { offers: [{ name }] })]) expect(stands).toEqual([]);
  });
});
