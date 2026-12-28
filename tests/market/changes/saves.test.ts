// tests/market/changes/saves.test.ts — BUILD §4.7, REQ-071 c3/c4/c6/c16
//
// What each save writes, and what it leaves concluded.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSiteLocaleStore } from "../../stores";
import { writeSiteLocale } from "@/lib/locale/site";
import { fakeDb, site } from "./harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const resolves = vi.fn(async (host: string) => !host.endsWith("unreachable.com"));
vi.mock("@/lib/egress", () => ({ resolvesInDns: (host: string) => resolves(host) }));

// What the check's model read of the site, at no cost.
vi.mock("@/lib/scan/market-evidence", () => ({ marketEvidence: () => ({ headline: "" }) }));
const READ = { category: "found by the check", buyer: "agencies", job: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", serves: null };
vi.mock("@/lib/market/infer/infer", () => ({ inferMarketFields: async () => ({ kind: "measured", value: READ }) }));
vi.mock("@/lib/market/infer/read-terms", () => ({ readMarketTerms: async () => ({ kind: "unmeasured", reason: "undeterminable" }) }));
vi.mock("@/lib/site-profile", () => ({ readSiteProfile: async () => null }));

const { saveCategory, saveDomain, saveLocale, saveRivals } = await import("@/lib/market/changes/declared");
const { afterSave } = await import("@/app/(account)/app/_shell/written");
const { copy } = await import("@/lib/presentation/copy");
const { concludeMarketForPass } = await import("@/lib/scan/market-conclusion");
const { readSiteMarket, writeSiteMarket } = await import("@/lib/market/infer/stored");

beforeEach(() => {
  db.reset();
  db.seed("sites", [site()]);
  resolves.mockClear();
});

describe("REQ-071 c6 — a new domain is not accepted unless the product can reach it", () => {
  it("a reachable address is saved, and the row carries it", async () => {
    const result = await saveDomain({ siteId: "site-1", domain: "newname.com" });
    expect(result.ok).toBe(true);
    expect(db.rows("sites")[0]!.domain).toBe("newname.com");
  });

  it("an unreachable address is refused and **nothing is written**", async () => {
    const result = await saveDomain({ siteId: "site-1", domain: "unreachable.com" });
    expect(result).toEqual({ ok: false, because: "unreachable" });
    expect(db.rows("sites")[0]!.domain).toBe("acme.test");
    expect(db.writes).toEqual([]);
  });

  it("a value that is not a domain at all is refused before any lookup is made", async () => {
    const result = await saveDomain({ siteId: "site-1", domain: "not a domain" });
    expect(result).toEqual({ ok: false, because: "unreachable" });
    expect(resolves).not.toHaveBeenCalled();
  });

  it("the address is canonicalised on the way in, so one site has one spelling", async () => {
    await saveDomain({ siteId: "site-1", domain: "HTTPS://WWW.NewName.com/pricing" });
    expect(db.rows("sites")[0]!.domain).toBe("newname.com");
  });

  it("a moved address says its line is new whether the check starts now or after the one running, never over the day's limit", () => {
    const next = copy("settings.market.saved.moved"), running = { started: false, because: "running" } as const, limit = { started: false, because: "daily_limit", nextAt: new Date(0) } as const;
    expect([{ started: true, scanId: "s" } as const, running].map((start) => afterSave(start, "UTC", true))).toEqual([next, next]);
    expect(afterSave(limit, "UTC", true)).toBe(afterSave(limit, "UTC"));
    expect(afterSave(running, "UTC")).toBe(copy("settings.market.saved.running"));
  });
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
    expect(db.writes).toEqual([]);
  });

  it("clearing the customer's own market stores none, and hands it back to ReachKit", async () => {
    db.seed("sites", [site({ market: { ...MARKET, categoryOverridden: true } })]);
    await saveCategory({ siteId: "site-1", category: " " });
    expect(await stored()).toMatchObject({ category: null, stored: { current: null, categoryOverridden: false } });
  });

  it("a new country or website drops what was read in the old one", async () => {
    await saveLocale({ siteId: "site-1", locale: { country: "GB", language: "en" } });
    expect((await stored()).stored).toMatchObject({ current: null });
    expect((await stored()).stored.area).toBeUndefined();
    db.seed("sites", [site({ market: MARKET })]);
    await saveDomain({ siteId: "site-1", domain: "newname.com" });
    expect(await stored()).toMatchObject({ domain: "newname.com", stored: { current: null } });
  });
});

describe("an edit saved while a check runs", () => {
  const EDITS = {
    website: { save: () => saveDomain({ siteId: "site-1", domain: "newname.com" }), stands: { domain: "newname.com", stored: { current: null } } },
    market: { save: () => saveCategory({ siteId: "site-1", category: "bookkeeping software" }), stands: { category: "bookkeeping software", stored: { current: null, categoryOverridden: true } } },
    country: { save: () => saveLocale({ siteId: "site-1", locale: { country: "GB", language: "en" } }), stands: { country: "GB", stored: { current: null } } },
    language: { save: () => saveLocale({ siteId: "site-1", locale: { country: "US", language: "de" } }), stands: { language: "de", stored: { current: null } } },
    competitors: { save: () => saveRivals({ siteId: "site-1", rivals: [{ domain: "theirs.com", origin: "typed" }] }), stands: { competitors: ["theirs.com"], stored: { rivalsOverridden: true } } },
  };

  it.each(Object.entries(EDITS))("a new %s stands, and what the check read before it is not written", async (_what, { save, stands }) => {
    db.seed("sites", [site({ market: { current: { category: "project management software" } }, country: "US", language: "en" })]);
    const read = (await readSiteMarket("site-1"))!;
    await save();
    expect(await writeSiteMarket("site-1", { stored: read.stored, category: "found by the check", competitors: ["found.com"] }, read)).toBe(false);
    expect(await readSiteMarket("site-1")).toMatchObject(stands);
  });

  it.each([
    ["a new country", { country: "GB", language: "en" }, null],
    ["a new country and language", { country: "DE", language: "de" }, null],
    ["the same pair", { country: "US", language: "en" }, "found by the check"],
  ] as const)("a check that crawled in US English, then finds %s, concludes only where it still holds", async (_what, locale, concluded) => {
    db.seed("sites", [site({ country: "US", language: "en" })]);
    await saveLocale({ siteId: "site-1", locale });
    const pass = await concludeMarketForPass({ siteId: "site-1", domain: "acme.test", scanId: "s1", cost: {} as never, pages: [{ url: "https://acme.test/", title: "Acme", text: "Acme" }], at: new Date(), measuredIn: { country: "US", language: "en" } });
    expect(pass?.category ?? null).toBe(concluded);
    expect(await readSiteMarket("site-1")).toMatchObject({ ...locale, stored: { current: concluded === null ? null : { category: concluded } } });
  });
});

it("the country a check read is stored only where none is saved, and only at the address it read", async () => {
  setSiteLocaleStore(null);
  const read = async (over: object) => (db.seed("sites", [site({ country: null, language: null, ...over })]), await writeSiteLocale("site-1", { country: "US", language: "en" }, "acme.test"), db.rows("sites")[0]!.country);
  expect([await read({}), await read({ country: "GB", language: "en" }), await read({ domain: "newname.com" })]).toEqual(["US", "GB", null]);
});

describe("REQ-071 c16 — an empty rival set is saved like any other", () => {
  it("the last rival can be removed and the account goes on running", async () => {
    await saveRivals({ siteId: "site-1", rivals: [] });
    expect(db.rows("sites")[0]!.competitors).toEqual([]);
  });
});
