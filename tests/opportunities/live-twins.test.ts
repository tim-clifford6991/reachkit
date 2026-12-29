// SPEC §6 *One URL per question*: a planned topic that is a live page's own question is never a second page.
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ dbAdmin: () => ({}), db: () => ({}) }));

import { choose } from "@/lib/opportunities/choose";
import { oneHead } from "@/lib/opportunities/cluster";
import type { OwnLivePage } from "@/lib/opportunities/refresh";
import { readOpportunity } from "@/lib/opportunities/row";
import { AT as PANEL_AT, panelSite, rowOf } from "../golden/plan/panel";

describe("a planned page that names a live page's product, with no top ten read", () => {
  it("is that page's twin, holds for other businesses, and ranks down within the week without chaining", () => {
    expect([
      ["Most Effective Generative Engine Optimization Solutions", "Best generative engine optimization tool: 6 options compared"],
      ["Ai Search Visibility Checker", "Best AI search visibility tools for founders (2026)"],
      ["AI Visibility Tool for Founders and Small Businesses", "Best AI search visibility tools for founders (2026)"],
      ["Leading Answer Engine Optimization Platforms for Ai Products", "Best Answer Engine Optimization Services for AI Visibility"],
      ["local seo tool", "best seo tools"],
      ["emergency plumbing services", "emergency plumber near me"],
      ["best crm software", "best project management software"],
    ].map(([mine, theirs]) => oneHead([mine], [theirs]))).toEqual([true, true, true, true, false, false, false]);
    const searches = [["A", "ai visibility tool", 300], ["B", "ai search visibility tool", 200], ["C", "search visibility software", 100], ["D", "local seo agency pricing", 50]] as const;
    const rows = searches.map(([id, query, volume], n) => ({ ...rowOf("x.com", { query, status: "open", type: "keyword_page", fit: 3, volume, ready: true }, n), id }));
    expect(choose({ rows, profile: panelSite("savvycal.com").profile, topTens: new Map(), live: [], at: PANEL_AT, from: "2026-10-20", days: 4 }).committed.map((e) => e.opportunityId)).toEqual(["C", "A", "D", "B"]);
  });
});

describe("a planned page that is a live page's twin", () => {
  it("is neither that page's update nor a new page", () => {
    const open = { ...rowOf("x.com", { query: "ai visibility tool", status: "open", type: "keyword_page", fit: 3, volume: 300, ready: true }, 0), id: "A" };
    const live = { url: "https://x.com/ai-visibility-tool", publishedAt: new Date(PANEL_AT.getTime() - 60 * 86_400_000), row: readOpportunity({ ...open, id: "live", status: "done" }) };
    const week = choose({ rows: [open], profile: panelSite("savvycal.com").profile, topTens: new Map(), live: [live as unknown as OwnLivePage], at: PANEL_AT, from: "2026-10-20", days: 4 });
    expect([week.committed, week.rejected]).toEqual([[], [{ opportunityId: "A", reason: "live_twin" }]]);
  });
});

describe("the stored judgement decides at the commit, over words, kinds and market names", () => {
  it("places a topic judged apart from the live page it resembles, and refuses it unjudged, in English and German", () => {
    const committed = (domain: string, query: string, page: string, uncovered?: string[]) => {
      const site = panelSite(domain), open = { ...rowOf(domain, { query, status: "open", type: "keyword_page", fit: 3, volume: 300, ready: true }, 0), id: "A" };
      const live = { url: `https://${domain}/live`, publishedAt: new Date(PANEL_AT.getTime() - 60 * 86_400_000), title: page, row: readOpportunity({ ...open, id: "live", target_query: page, title: page, status: "done" }) };
      const row = { ...open, evidence: { ...(open.evidence as object), ...(uncovered === undefined ? {} : { uncovered }) } } as typeof open;
      return choose({ rows: [row], profile: site.profile, market: site.market, topTens: new Map(), live: [live as unknown as OwnLivePage], at: PANEL_AT, from: "2026-10-20", days: 4 }).committed.length;
    };
    for (const [domain, query, page] of [["savvycal.com", "meeting scheduling software pricing", "meeting scheduling software"], ["baeckerei-hinkel.de", "bäckerei düsseldorf öffnungszeiten", "bäckerei düsseldorf"]] as const)
      expect([committed(domain, query, page), committed(domain, query, page, [page])]).toEqual([0, 1]);
  });
});

describe("a topic holding any search Google shows our page for", () => {
  it("is that page's twin though it was judged apart by its own search, and no kept topic takes the search on", () => {
    const [page, shown] = ["water heater repair", "why does my tank leak"], day = "2026-10-19T00:00:00.000Z";
    const row = (id: string, query: string, over: object = {}) => ({ ...rowOf("x.com", { query, status: "open", type: "keyword_page", fit: 3, volume: 300, ready: true }, 0), id, ...over });
    const google = { impressions: 40, clicks: 1, queries: [{ query: shown, impressions: 20, clicks: 1, position: 9 }] };
    const live = { url: "https://x.com/w", publishedAt: new Date(PANEL_AT.getTime() - 60 * 86_400_000), title: page, reading: { at: day, google }, row: readOpportunity({ ...row("live", page), status: "done" }) } as unknown as OwnLivePage;
    const week = (rows: ReturnType<typeof row>[], absorbs: string[]) => {
      const open = rows.map((one, n) => (n === rows.length - 1 ? { ...one, absorbed_queries: absorbs, evidence: { ...(one.evidence as object), uncovered: [page] } } : one)) as typeof rows;
      const { committed, rejected } = choose({ rows: open, profile: panelSite("savvycal.com").profile, topTens: new Map(), live: [live], at: PANEL_AT, from: "2026-10-20", days: 4 });
      return [committed.map((one) => one.opportunityId), rejected.map((one) => [one.opportunityId, one.reason])];
    };
    expect(week([row("A", "tank flushing cost")], [])).toEqual([["A"], []]);
    expect(week([row("A", "tank flushing cost")], [shown])).toEqual([[], [["A", "live_twin"]]]);
    expect(week([row("B", "tank flushing cost"), row("A", "tank flushing cost")], [shown])).toEqual([["B"], [["A", "live_twin"]]]);
  });
});
