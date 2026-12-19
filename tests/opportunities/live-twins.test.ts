// SPEC §6 *One URL per question*: a planned topic that is a live page's own question is never a second page.
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ dbAdmin: () => ({}), db: () => ({}) }));

import { choose } from "@/lib/opportunities/choose";
import { oneHead } from "@/lib/opportunities/cluster";
import type { OwnLivePage } from "@/lib/opportunities/refresh";
import { readOpportunity } from "@/lib/opportunities/store";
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
    expect(choose({ rows, fixRows: [], profile: panelSite("savvycal.com").profile, cited: [], topTens: new Map(), live: [], at: PANEL_AT, from: "2026-10-20", days: 4 }).committed.map((e) => e.opportunityId)).toEqual(["C", "D", "A", "B"]);
  });
});

describe("a planned page that is a live page's twin", () => {
  it("is neither that page's update nor a new page", () => {
    const open = { ...rowOf("x.com", { query: "ai visibility tool", status: "open", type: "keyword_page", fit: 3, volume: 300, ready: true }, 0), id: "A" };
    const live = { url: "https://x.com/ai-visibility-tool", publishedAt: new Date(PANEL_AT.getTime() - 60 * 86_400_000), row: readOpportunity({ ...open, id: "live", status: "done" }) };
    const week = choose({ rows: [open], fixRows: [], profile: panelSite("savvycal.com").profile, cited: [], topTens: new Map(), live: [live as unknown as OwnLivePage], at: PANEL_AT, from: "2026-10-20", days: 4 });
    expect([week.committed, week.rejected]).toEqual([[], [{ opportunityId: "A", reason: "live_twin" }]]);
  });
});
