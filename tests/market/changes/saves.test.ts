// tests/market/changes/saves.test.ts — BUILD §4.7, REQ-071 c3/c4/c6/c16
//
// What each save writes, and what it leaves concluded.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSiteLocaleStore } from "../../stores";
import { shownPlace } from "@/lib/locale/place";
import { writeSiteLocale } from "@/lib/locale/site";
import { fakeDb, site } from "./harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

vi.mock("@/lib/egress", () => ({ resolvesInDns: async () => true }));

// What the check's model read of the site, at no cost.
vi.mock("@/lib/scan/market-evidence", () => ({ marketEvidence: () => ({ headline: "", answers: [], topTens: [] }) }));
const READ = { category: "found by the check", buyer: "agencies", job: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", serves: null };
const PROFILE = { category: "found by the check", job: "", offeringType: "", vocabulary: [], brandTokens: [], namedRivals: [], audienceTerms: [] };
const BRIEF = { brief: { name: null, profile: PROFILE, lines: [], industry: [], readAt: "2026-09-07T06:00:00.000Z", hash: "h", pages: 1 }, market: READ, products: [], claims: [], voice: null, proposed: { terms: [], needs: [], place: null } };
const RIVALS = ["asana.com", "monday.com"].map((domain) => ({ domain, name: domain, basis: "ranks", reason: "" }));
/** The calls that do not come back before one does. */
const lost = vi.hoisted(() => ({ market: 0, rivals: 0, store: false, edits: false, read: {} as object, report: null as object | null, sized: [] as unknown[], because: undefined as string | undefined }));
const answer = (call: "market" | "rivals", value: unknown) => (lost[call]-- > 0 ? { kind: "unmeasured", reason: "undeterminable", because: lost.because } : { kind: "measured", value });
vi.mock("@/lib/market/infer/brief", async (original) => ({ ...(await original<object>()), readBrief: async () => answer("market", BRIEF) }));
vi.mock("@/lib/site-profile/own-words", () => ({ ownWords: async ({ pages }: { pages: { unread?: string }[] }) => pages.filter((page) => page.unread === undefined), readAgain: async (urls: string[]) => new Map(urls.map((url) => [url, "Our home page."])) }));
vi.mock("@/lib/market/infer/infer", () => ({ inferRivals: async () => answer("rivals", { rivals: RIVALS, sources: [] }) }));
vi.mock("@/lib/market/rivals/verify", () => ({ verifyRivalDomains: async ({ rivals }: { rivals: unknown }) => ({ rivals, fixed: [], dropped: [] }) }));
vi.mock("@/lib/market/infer/read-demand", () => ({ readBrandDemand: async () => ({ kind: "unmeasured", reason: "undeterminable" }) }));
vi.mock("@/lib/market/infer/read-terms", () => ({ readMarketTerms: async (_c: unknown, a: { proposed: unknown }) => (lost.sized.push(a.proposed), { kind: "unmeasured", reason: "undeterminable" }) }));
vi.mock("@/lib/scan/report", async (original) => ({ ...(await original<object>()), readSiteReport: async () => lost.report }));
vi.mock("@/lib/site-profile/business/edits", async (original) => { const real = await original<{ readBusinessEdits: (site: string) => unknown }>(); return { ...real, readBusinessEdits: async (site: string) => { if (lost.edits) throw new Error("not read"); return real.readBusinessEdits(site); } }; });
vi.mock("@/lib/site-profile", () => ({ readSiteProfile: async () => null, writeSiteReading: async (_domain: string, read: object) => { if (lost.store) throw new Error("not stored"); lost.read = read; } }));

const { declaredAnswers, saveCategory, saveDomain, saveLocale, savePlace, saveRivals } = await import("@/lib/market/changes/declared");
const { concludeMarketForPass, recheckRivals } = await import("@/lib/scan/market-conclusion");
const { confirmMarket, readSiteMarket, writePlace, writeSiteMarket } = await import("@/lib/market/infer/stored");
const { approveHomepage } = await import("@/lib/market/homepage-store");

beforeEach(() => {
  db.reset();
  Object.assign(lost, { market: 0, rivals: 0, because: undefined, store: false, edits: false, report: null, sized: [] });
  db.seed("sites", [site()]);
});

describe("a changed answer leaves the old market's conclusion behind", () => {
  const MARKET = { current: { category: "project management software", buyer: "agencies" }, categoryOverridden: false, area: { place: { name: "Leeds" }, by: "read" } };
  const stored = async () => (await readSiteMarket("site-1"))!;
  beforeEach(() => db.seed("sites", [site({ market: MARKET, country: "US", language: "en" })]));

  it("a new market reads as not concluded until a pass concludes it", async () => {
    await saveCategory({ siteId: "site-1", category: "bookkeeping software" });
    expect(await stored()).toMatchObject({ category: "bookkeeping software", stored: { current: null, categoryOverridden: true } });
  });

  it("the market already in force writes nothing, so it stays ReachKit's to keep current", async () => {
    for (const category of ["project management software ", ""]) expect(await saveCategory({ siteId: "site-1", category })).toEqual({ ok: true, changed: false });
    expect(await saveLocale({ siteId: "site-1", locale: { country: "US", language: "en" } })).toEqual({ ok: true, changed: false });
    db.seed("sites", [site({ market: { ...MARKET, area: { place: { name: "London", region: "Greater London, England" }, by: "read" } } })]);
    expect(await savePlace({ siteId: "site-1", place: "London, Greater London, England" })).toEqual({ ok: true, changed: false });
    const manchester = { name: "Manchester", region: "Greater Manchester", location: "Manchester,Manchester,England,United Kingdom" };
    db.seed("sites", [site({ market: { ...MARKET, area: { place: manchester, by: "founder", located: true } } })]);
    expect([manchester, { name: "Hamburg", region: "Altona", location: "Hamburg,Hamburg,Germany" }].map(shownPlace)).toEqual(["Manchester, England", "Hamburg"]);
    for (const place of ["Manchester, England", "Manchester, Greater Manchester"]) expect(await savePlace({ siteId: "site-1", place })).toEqual({ ok: true, changed: false });
    db.seed("sites", [site({ market: { current: null } })]);
    expect(await savePlace({ siteId: "site-1", place: null })).toEqual({ ok: true, changed: false });
    expect(db.writes).toEqual([]);
  });

  it("clearing the customer's own market stores none, and hands it back to ReachKit", async () => {
    db.seed("sites", [site({ market: { ...MARKET, categoryOverridden: true } })]);
    await saveCategory({ siteId: "site-1", category: " " });
    expect(await stored()).toMatchObject({ category: null, stored: { current: null, categoryOverridden: false } });
  });

  it("a new country or website drops what was read in the old one", async () => {
    expect((await declaredAnswers("site-1")).area?.by).toBe("read");
    await saveLocale({ siteId: "site-1", locale: { country: "GB", language: "en" } });
    expect((await stored()).stored).toMatchObject({ current: null });
    expect((await stored()).stored.area).toBeUndefined();
    db.seed("sites", [site({ market: { ...MARKET, area: { place: { name: "Cambridge", region: "Greater Boston", location: "Cambridge,Massachusetts,United States" }, by: "founder", located: true } } })]);
    expect((await declaredAnswers("site-1")).area?.by).toBe("founder");
    await saveLocale({ siteId: "site-1", locale: { country: "GB", language: "en" } });
    expect((await stored()).stored.area).toEqual({ place: { name: "Cambridge", region: "Greater Boston" }, by: "founder" });
    db.seed("sites", [site({ market: MARKET })]);
    await saveDomain({ siteId: "site-1", domain: "newname.com" });
    expect(await stored()).toMatchObject({ domain: "newname.com", stored: { current: null } });
  });
});

it("a changed market keeps what was read of the business, and a changed website does not", async () => {
  const seeded = () => db.seed("sites", [site({ market: { current: { category: "project management software" }, brief: BRIEF.brief }, country: "US", language: "en" })]);
  const brief = async () => (await readSiteMarket("site-1"))!.stored.brief;
  seeded();
  await saveCategory({ siteId: "site-1", category: "bookkeeping software" });
  expect(await brief()).toEqual(BRIEF.brief);
  seeded();
  await saveDomain({ siteId: "site-1", domain: "newname.com" });
  expect(await brief()).toBeUndefined();
});

describe("an edit saved while a check runs", () => {
  const EDITS: Record<string, { save: () => Promise<unknown>; stands: object; area?: object }> = {
    website: { save: () => saveDomain({ siteId: "site-1", domain: "newname.com" }), stands: { domain: "newname.com", stored: { current: null } } },
    market: { save: () => saveCategory({ siteId: "site-1", category: "bookkeeping software" }), stands: { category: "bookkeeping software", stored: { current: null, categoryOverridden: true } } },
    country: { save: () => saveLocale({ siteId: "site-1", locale: { country: "GB", language: "en" } }), stands: { country: "GB", stored: { current: null } } },
    language: { save: () => saveLocale({ siteId: "site-1", locale: { country: "US", language: "de" } }), stands: { language: "de", stored: { current: null } } },
    "city of the same name": { area: { place: { name: "Springfield", region: "IL" }, by: "read" }, save: () => savePlace({ siteId: "site-1", place: "Springfield, MA" }), stands: { stored: { current: null, area: { place: { name: "Springfield", region: "MA" }, by: "founder" } } } },
    "city of the same name at setup": { area: { place: { name: "Springfield", region: "IL" }, by: "read" }, save: () => writePlace("site-1", "Springfield, MA"), stands: { stored: { area: { place: { name: "Springfield", region: "MA" }, by: "founder" } } } },
    "answer of no city": { area: { place: { name: "Leeds" }, by: "read" }, save: () => savePlace({ siteId: "site-1", place: "" }), stands: { stored: { current: null, area: { place: null, by: "founder" } } } },
    competitors: { save: () => saveRivals({ siteId: "site-1", rivals: [{ domain: "theirs.com" }] }), stands: { competitors: ["theirs.com"], stored: { rivalsOverridden: true } } },
  };

  it.each(Object.entries(EDITS))("a new %s stands, and what the check read before it is not written", async (_what, { save, stands, area }) => {
    const found = () => db.seed("sites", [site({ market: { current: { category: "project management software" }, ...(area === undefined ? {} : { area }) }, country: "US", language: "en" })]);
    found();
    const read = (await readSiteMarket("site-1"))!;
    const write = () => writeSiteMarket("site-1", { stored: read.stored, category: "found by the check", competitors: ["found.com"] }, read);
    await save();
    expect(await write()).toBe(false);
    expect(await readSiteMarket("site-1")).toMatchObject(stands);
    // And where the save lands between the check's own read of the row and its write.
    const saved = db.rows("sites")[0]!;
    found();
    const client = db.client as { from(table: string): unknown }, from = client.from;
    let calls = 0;
    const spy = vi.spyOn(client, "from").mockImplementation((table) => ((calls += 1) === 2 ? db.seed("sites", [saved]) : undefined, from(table)));
    expect(await write().finally(() => spy.mockRestore())).toBe(false);
    expect(await readSiteMarket("site-1")).toMatchObject(stands);
  });

  it.each([
    ["a new country", { country: "GB", language: "en" }, null],
    ["a new country and language", { country: "DE", language: "de" }, null],
    ["the same pair", { country: "US", language: "en" }, "found by the check"],
  ] as const)("a check that crawled in US English, then finds %s, concludes only where it still holds", async (_what, locale, concluded) => {
    db.seed("sites", [site({ country: "US", language: "en" })]);
    await saveLocale({ siteId: "site-1", locale });
    const pass = await concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {} as never, pages: [{ url: "https://acme.test/", title: "Acme", text: "Acme" }], at: new Date(), measuredIn: { country: "US", language: "en" }, stopNow: () => null });
    expect(pass.market?.category ?? null).toBe(concluded);
    expect(await readSiteMarket("site-1")).toMatchObject({ ...locale, stored: { current: concluded === null ? null : { category: concluded } } });
  });
});

it("the customer's answer stands for the market it was given for, overrides nothing, and a changed market has none", async () => {
  const site1 = async () => (await readSiteMarket("site-1"))!.stored;
  const check = (at: string) => concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: at, cost: {} as never, pages: [{ url: "https://acme.test/", title: "Acme", text: "Acme" }], stopNow: () => null, at: new Date(at), measuredIn: { country: "US", language: "en" } });
  db.seed("sites", [site({ category: null, country: "US", language: "en" })]);
  await check("2026-09-07T06:00:00.000Z");
  const { adoptedAt } = await site1();
  expect(await confirmMarket("site-1", "2026-09-01T06:00:00.000Z")).toBe(false);
  expect(await confirmMarket("site-1", adoptedAt!)).toBe(true);
  await check("2026-09-14T06:00:00.000Z");
  expect(await site1()).toMatchObject({ adoptedAt, confirmedAt: expect.any(String), categoryOverridden: false, rivalsOverridden: false });

  await saveCategory({ siteId: "site-1", category: "bookkeeping software" });
  await saveRivals({ siteId: "site-1", rivals: [{ domain: "theirs.com" }] });
  await check("2026-09-15T06:00:00.000Z");
  expect(await site1()).toMatchObject({ adoptedAt: "2026-09-15T06:00:00.000Z", current: { category: "bookkeeping software" } });
  expect((await site1()).confirmedAt).toBeUndefined();
});

it("a homepage put live while a check stores its market loses nothing, and neither does the check", async () => {
  const market = { current: { category: "project management software" }, homepage: { kind: "shop" } }, rivalsCheckedAt = "2026-09-14T06:00:00.000Z";
  db.seed("sites", [site({ market })]);
  const read = (await readSiteMarket("site-1"))!;
  /** One write, with the other's stored between its read and its write. */
  const around = async (write: () => Promise<unknown>, other: object) => {
    db.seed("sites", [site({ market })]);
    const client = db.client as { from(table: string): unknown }, from = client.from;
    let calls = 0;
    const spy = vi.spyOn(client, "from").mockImplementation((table) => {
      if ((calls += 1) === 2) db.rows("sites")[0]!.market = { ...market, ...other };
      return from(table);
    });
    await write().finally(() => spy.mockRestore());
    return db.rows("sites")[0]!.market;
  };
  const both = { rivalsCheckedAt, homepage: { kind: "shop", approved: true } };
  expect(await around(() => approveHomepage("site-1"), { rivalsCheckedAt })).toMatchObject(both);
  expect(await around(() => writeSiteMarket("site-1", { stored: { ...read.stored, rivalsCheckedAt } }, read), { homepage: both.homepage })).toMatchObject(both);
});

it("an answer keeps what a check stores while it lands, and answers no market it was not shown", async () => {
  const market = { current: { category: "bookkeeping software", rivals: [] as object[] }, adoptedAt: "2026-09-07T06:00:00.000Z" };
  /** One press, with `meanwhile` stored after each of its first `times` reads. */
  const press = async (meanwhile: (n: number) => object, times: number) => {
    db.seed("sites", [site({ category: "bookkeeping software", market })]);
    const client = db.client as { from(table: string): unknown }, from = client.from;
    let calls = 0;
    const spy = vi.spyOn(client, "from").mockImplementation((table) => {
      calls += 1;
      if (calls % 2 === 0 && calls / 2 <= times) db.rows("sites")[0]!.market = { ...market, ...meanwhile(calls / 2) };
      return from(table);
    });
    const saved = await confirmMarket("site-1", market.adoptedAt).finally(() => spy.mockRestore());
    return [saved, db.rows("sites")[0]!.market];
  };
  const checked = (n: number) => ({ current: { ...market.current, rivals: RIVALS }, rivalsCheckedAt: `2026-09-14T06:00:0${n}.000Z` });
  expect(await press(checked, 1)).toEqual([true, { ...market, ...checked(1), confirmedAt: expect.any(String) }]);
  expect(await press(checked, 2)).toEqual([false, { ...market, ...checked(2) }]);
  const adopted = { adoptedAt: "2026-09-14T06:00:00.000Z" };
  expect(await press(() => adopted, 1)).toEqual([false, { ...market, ...adopted }]);
});

it("the country a check read is stored only where none is saved, and only at the address it read", async () => {
  setSiteLocaleStore(null);
  const read = async (over: object) => (db.seed("sites", [site({ country: null, language: null, ...over })]), await writeSiteLocale("site-1", { country: "US", language: "en" }, "acme.test"), db.rows("sites")[0]!.country);
  expect([await read({}), await read({ country: "GB", language: "en" }), await read({ domain: "newname.com" })]).toEqual(["US", "GB", null]);
});

describe("a site whose market stands", () => {
  const standing = { current: { ...READ, rivals: RIVALS } }, HELD = { ...BRIEF.brief, hash: "older" };
  const pass = (pages: object[] = [{ url: "https://acme.test/", title: "Acme", text: "Acme" }]) =>
    concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {} as never, pages: pages as never, at: new Date(), measuredIn: { country: "US", language: "en" }, stopNow: () => null });
  const seeded = (market: object) => db.seed("sites", [site({ market, country: "US", language: "en" })]);

  it.each([
    ["its first brief is lost twice", standing, { market: 2 }],
    ["its home page could not be read", standing, { home: false }],
    ["its brief is lost", { ...standing, brief: HELD }, { market: 1 }],
    ["what was read is not stored", { ...standing, brief: HELD }, { store: true }],
  ])("is still measured where %s", async (_what, market, fault) => {
    seeded(market);
    Object.assign(lost, { report: { market: { kind: "measured", value: { profile: PROFILE }, at: "2026-08-31T06:00:00.000Z" } } }, fault);
    expect(await pass("home" in fault ? [] : undefined)).toMatchObject({ profile: { kind: "measured", value: PROFILE }, market: { category: READ.category } });
  });

  it("stores no claim once the page of its last one is gone, and none of its differences", async () => {
    const line = (about: string) => ({ about, text: "Plans in a day", at: "2026-08-31T06:00:00.000Z", quote: "Plans in a day", source: "https://acme.test/gone" });
    seeded({ current: { ...standing.current, differentiators: ["Plans in a day"] }, brief: { ...HELD, pages: 2, lines: [line("claim"), line("difference")] } });
    await pass();
    expect(lost.read).toMatchObject({ products: [], claims: [] });
    expect((await readSiteMarket("site-1"))!.stored).toMatchObject({ current: { differentiators: [] }, brief: { lines: [], pages: 1 } });
  });

  it("keeps its brief where the crawl reached the home page alone", async () => {
    seeded({ ...standing, brief: HELD });
    lost.market = 1;
    await concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {} as never, pages: [{ url: "https://acme.test/", title: "Acme", text: "Acme" }], homeAlone: true, at: new Date(), measuredIn: { country: "US", language: "en" }, stopNow: () => null });
    expect([lost.market, (await readSiteMarket("site-1"))!.stored.brief]).toEqual([1, HELD]);
  });

  it("is not read again without the customer's answers where they cannot be read", async () => {
    seeded({ ...standing, brief: HELD });
    Object.assign(lost, { edits: true, market: 1 });
    await pass();
    expect([lost.market, (await readSiteMarket("site-1"))!.stored.brief]).toEqual([1, HELD]);
  });
});

describe("a new customer, whom setup asks for no market or competitors", () => {
  /** The first pass's two moments, on a home page whose profile names no category. */
  async function firstPass(unread?: string, stopped = false) {
    const { readMarket } = await import("@/lib/scan/pass/market");
    db.seed("sites", [site({ category: null, competitors: [], market: { current: null }, country: "US", language: "en" })]);
    const sections = { measurement: { text: { home: "Hello." }, locale: { country: "US", language: "en" }, ownRankedRows: [] }, pagesRead: [{ url: "https://acme.test/", title: "Acme", h1: "", text: "Plan every project.", ...(unread === undefined ? {} : { unread }) }], market: null, marketThin: null, profile: null };
    // Stopped once the market is concluded, so nothing after it is bought here.
    const bounds = { stopNow: () => (stopped || sections.market !== null ? "time_ceiling" : null), remainingMs: () => 0 };
    await readMarket({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {}, startedAt: new Date(), parameters: {}, bounds, sections } as never);
    await recheckRivals({ siteId: "site-1", domain: "acme.test", cost: {} as never, report: { scanId: "s1", domain: "acme.test", stoppedReason: "complete", rivals: { kind: "unmeasured" } } as never, at: new Date() });
    return { sections, site: await readSiteMarket("site-1") };
  }

  it("has both after the first check, though each call is lost once", async () => {
    Object.assign(lost, { market: 1, rivals: 1 });
    expect((await firstPass()).site).toMatchObject({ category: READ.category, competitors: ["asana.com", "monday.com"], stored: { current: { category: READ.category } } });
  });

  it.each([
    ["a readable page that names nothing", "market_not_named", false, { profile: null, marketThin: "market_not_named" }],
    ["a call lost as the pass's time ran out", undefined, true, { profile: { kind: "unmeasured" }, marketThin: null }],
  ])("%s leaves no market, and the call is asked once", async (_what, because, stopped, left) => {
    Object.assign(lost, { market: 1, because });
    expect(await firstPass(undefined, stopped)).toMatchObject({ sections: left, site: { category: null, competitors: [], stored: { current: null } } });
    expect(lost.market).toBe(0);
  });

  it("keeps what was read for its searches where it could not be stored", async () => {
    Object.assign(lost, { store: true });
    expect(await firstPass(undefined, true)).toMatchObject({ sections: { profile: { value: PROFILE }, market: null }, site: { stored: { current: null } } });
  });

  it("keeps its searches' terms where only its listing in search could be read", async () => {
    await concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {} as never, pages: [], listing: "acme planner", at: new Date(), measuredIn: { country: "US", language: "en" }, stopNow: () => null });
    expect(lost.sized).toEqual([BRIEF.proposed]);
  });

  it("asks for its competitors once where the call spent its whole time", async () => {
    Object.assign(lost, { rivals: 1, because: "timeout" });
    expect([(await firstPass()).site?.competitors, lost.rivals]).toEqual([[], 0]);
  });

  it("has no market guessed where no page of the site could be read", async () => {
    expect(await firstPass("bot_protection")).toMatchObject({ sections: { profile: null, marketThin: "market_not_named" }, site: { category: null, competitors: [], stored: { current: null } } });
  });
});
