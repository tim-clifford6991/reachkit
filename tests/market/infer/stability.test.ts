// #1185 (owner D28): a new market replaces the standing one only when seen
// twice or clearly better supported; rivals are re-checked every pass; a
// founder's override always stands.
import { describe, expect, it } from "vitest";
import { settleMarket, settleRivals, type MarketFields, type StoredMarketWithChange } from "@/lib/market/infer/stability";
import { EMPTY_STORED_MARKET, type RivalConclusion } from "@/lib/market/infer/types";

const AT = new Date("2026-10-02T12:00:00Z");

function market(category: string, synonyms: string[] = []): MarketFields {
  return {
    buyer: "small businesses",
    job: "be named in AI answers",
    category,
    synonyms,
    differentiators: ["writes a page a day"],
    notOurMarket: ["SEO software"],
    categoryReason: `The site leads with ${category}.`,
  };
}

const EMPTY: StoredMarketWithChange = { ...EMPTY_STORED_MARKET, lastChange: null };
const VISIBILITY = market("AI search visibility", ["AI visibility software", "generative engine optimization"]);

function standing(m: MarketFields): StoredMarketWithChange {
  return { ...EMPTY, current: { ...m, rivals: [] }, adoptedAt: "2026-09-01T00:00:00Z" };
}

const settle = (stored: StoredMarketWithChange, fresh: MarketFields, siteText = "") =>
  settleMarket({ stored, standing: "SEO software", fresh, siteText, scanId: "scan-2", at: AT });

describe("the market", () => {
  it("never replaces a category the founder set", () => {
    const stored = { ...standing(market("payroll software")), categoryOverridden: true };
    const { next, adopted } = settle(stored, VISIBILITY);
    expect(adopted).toBe(false);
    expect(next).toBe(stored);
  });
});

function rival(domain: string): RivalConclusion {
  return { domain, name: domain, basis: "ai_answer", reason: `${domain} sells AI visibility tracking.` };
}

describe("the rivals", () => {
  const stored = standing(VISIBILITY);
  const recheck = (s: StoredMarketWithChange, current: string[], fresh: RivalConclusion[]) =>
    settleRivals({ stored: s, standing: current, fresh, scanId: "scan-2", at: AT });

  it("never replaces rivals the founder set", () => {
    const own = { ...stored, rivalsOverridden: true };
    expect(recheck(own, ["mine.com"], [rival("peec.ai")])).toMatchObject({ changed: false, rivals: ["mine.com"] });
  });
});

// SPEC §6 (owner D65 of 2026-10-07, issue 1303). The names are any market's:
// five plumbers' software products would settle the same way.
describe("D65 — the rivals do not swap on one pass", () => {
  const sized = (domain: string, volume: number): RivalConclusion => ({ ...rival(domain), volume });
  const FIVE = [sized("a.com", 6000), sized("b.com", 900), sized("c.com", 600), sized("d.com", 500), sized("e.com", 300)];
  const held: StoredMarketWithChange = { ...standing(VISIBILITY), current: { ...VISIBILITY, rivals: FIVE } };
  const domains = FIVE.map((r) => r.domain);
  const pass = (s: StoredMarketWithChange, current: readonly string[], fresh: RivalConclusion[], scanId: string) =>
    settleRivals({ stored: s, standing: current, fresh, scanId, at: AT });
  /** A pass that leaves `d.com` out and names a stronger newcomer. */
  const withoutD = [...FIVE.filter((r) => r.domain !== "d.com"), sized("new.com", 2400)].sort((x, y) => y.volume! - x.volume!);

  it("the second pass in a row that leaves it out drops it, and the newcomer takes its place", () => {
    const first = pass(held, domains, withoutD, "scan-1");
    const second = pass(first.next, first.rivals, withoutD, "scan-2");
    expect(second.changed).toBe(true);
    expect(second.rivals).toEqual(["a.com", "new.com", "b.com", "c.com", "e.com"]);
    expect(second.next.lastChange).toMatchObject({ dropped: ["d.com"], added: [{ domain: "new.com" }] });
  });
});
