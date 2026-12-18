// SPEC §6 *One URL per question*, §7 *Stop a live page*: two live hosted pages of one question merge into the one with
// more Google impressions as its next update, through the real re-check, publish, move and state machine; only the
// database is doubled.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../publish/harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
vi.mock("next/cache", () => ({ revalidateTag: () => undefined }));

import { mergedLive, withMerged } from "@/lib/generate/merged";
import { choose } from "@/lib/opportunities/choose";
import { publish } from "@/lib/publish/attempt";
import { liveQuestion, oneHead } from "@/lib/opportunities/cluster";
import { livePairs, liveTopicVerdict, liveTwins, retireOffTopicPages, type LiveTopicPage, type LiveTopicSite } from "@/lib/opportunities/live-topics";
import type { OwnLivePage } from "@/lib/opportunities/refresh";
import { readOpportunity, type OpportunityRow } from "@/lib/opportunities/store";
import { AT as PANEL_AT, panelSite, rowOf } from "../golden/plan/panel";
import type { Opportunity } from "@/lib/opportunities/types";

const AT = new Date(Date.UTC(2026, 10, 18, 7, 0, 0));
const HOST = "content.reachkit.app";
const A = `https://${HOST}/ai-search-visibility-pricing`;
const B = `https://${HOST}/ai-visibility-pricing`;
const VOLUME = { kind: "measured", value: 50, at: "2026-10-05T00:00:00.000Z" };
const read = (impressions: number, clicks = 1) => ({ at: "2026-11-16T05:00:00.000Z", google: { impressions, clicks, indexed: true, lastCrawl: null } });
const reason = (google: unknown) => ({ at: "2026-11-16T05:00:00.000Z", google });
const A_BODY = ":::answer\nPlans start at $29.\n:::\n\n:::takeaways\n- Plans start at $29.\n:::\n\n## Plans\n\n| Plan | Price |\n|---|---|\n| Starter | $29 |\n\n## Free tier\n\nThere is a free tier.\n\nPick the plan that fits.";
const B_BODY = ":::answer\nEvery plan tracks prompts.\n:::\n\n## What a plan includes\n\n- Prompt tracking\n- Weekly reports\n\n## Free tier\n\nThere is a free tier with ten prompts a month.\n\nStart free.";
const READY = { site_id: "s1", transitions: [], hard_rules_passed: true, publishable_since: null, veto_deadline: null, approved_at: null, state: "approved", title: "AI search visibility pricing" };
const OPEN_GUARDS = { claimRecheckOutstanding: async () => false, outstandingMatch: async () => null, reachKitStopped: async () => false, isPublishingOn: async () => true, hasCeilingRoom: async () => true, destinationWorking: async () => true, rule: { becomesPublishable: () => true } };

function row(id: string, query: string): Row {
  return {
    id, site_id: "s1", scan_id: "scan-1", family: "write", type: "keyword_page", target_query: query, target_ref: null, proposed_slug: null,
    title: query, volume: VOLUME, evidence: { family: "write", query, volume: VOLUME }, acceptance: null, effort: 1, status: "queued",
    cluster_key: "pricing visibility", absorbed_queries: [], ready: true, created_at: "2026-10-05T00:00:00.000Z",
  };
}

function seed(bReading: unknown, aReading: unknown = read(120)): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [{ id: "s1", domain: "reachkit.app", market: null, mode: "autopilot", veto_hours: 24, publishing_enabled: true, timezone: "UTC" }]);
  db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", hostname: HOST, health: "ok", config: null, deleted_at: null }]);
  db.seed("opportunities", [row("oA", "ai search visibility pricing"), row("oB", "ai visibility pricing")]);
  const draft = { site_id: "s1", state: "published", transitions: [], meta: {} };
  db.seed("drafts", [{ ...draft, id: "dA", opportunity_id: "oA", title: "AI search visibility pricing", body_md: A_BODY }, { ...draft, id: "dB", opportunity_id: "oB", title: "AI visibility pricing", body_md: B_BODY }]);
  const live = { site_id: "s1", destination: "hosted", delivery_state: "delivered", unpublished_at: null };
  db.seed("publications", [
    { ...live, id: "pA", draft_id: "dA", live_url: A, published_at: "2026-10-07T07:00:00.000Z", search_reading: aReading },
    { ...live, id: "pB", draft_id: "dB", live_url: B, published_at: "2026-10-03T07:00:00.000Z", search_reading: bReading },
  ]);
}

describe("live twins", () => {
  beforeEach(() => seed(read(40)));

  it("merges the page with fewer impressions as the other's update: both stay live until it publishes with both pages' sections, then the merged address answers 301", async () => {
    const outcome = await retireOffTopicPages({ now: AT });
    const pub = (id: string) => db.rows("publications").find((p) => p.id === id);

    expect(outcome.merged).toEqual([{ liveUrl: B, into: A }]);
    expect(db.rows("publications").every((p) => p.unpublished_at === null)).toBe(true);
    const update = db.rows("opportunities").find((o) => o.family === "improve" && o.target_ref === A);
    expect(update?.evidence).toMatchObject({ merges: [B], shortfall: { kind: "due", cause: "merge" } });

    const six = [1, 2, 3, 4, 5, 6].map((n) => ({ question: `A question ${n}?`, answer: `A answer ${n}.` })), three = [1, 2, 3].map((n) => ({ question: `B question ${n}?`, answer: `B answer ${n}.` }));
    db.seed("drafts", db.rows("drafts").map((d) => (d.id === "dB" ? { ...d, meta: { faq: three } } : d)));
    const sixAndThree = await mergedLive("s1", [B], { markdown: A_BODY, faq: six });
    expect([three.every(({ answer }) => sixAndThree.markdown.includes(answer)), sixAndThree.faq.length, sixAndThree.merged]).toEqual([true, 6, [{ url: B, draftId: "dB" }]]);
    const body = withMerged(A_BODY, [B_BODY]);
    for (const kept of ["## Plans", "| Starter | $29 |", "## What a plan includes", "- Weekly reports", "ten prompts a month"]) expect(body).toContain(kept);
    expect(body.trimEnd().endsWith("Pick the plan that fits.")).toBe(true);
    db.seed("drafts", [...db.rows("drafts"), { ...READY, id: "dM", opportunity_id: update!.id, body_md: body, meta: { pack: { live: { merged: [{ url: B, draftId: "dB" }] } } } }]);
    const published = await publish({ draftId: "dM", destination: "hosted", by: { kind: "system", job: "publish/execute" }, at: AT, deps: OPEN_GUARDS });

    expect(published).toMatchObject({ ok: true, liveUrl: A });
    expect(pub("pB")).toMatchObject({ unpublished_at: AT.toISOString(), merged_into: published.ok ? published.publicationId : null });
    expect(db.rows("drafts").find((d) => d.id === "dB")?.state).toBe("unpublished");
    expect(db.rows("publications").find((p) => p.draft_id === "dM")).toMatchObject({ delivery_state: "delivered", live_url: A });
    expect(db.rows("drafts").length).toBe(3);
  });

  it("leaves the merged address live when it published a newer version after the update copied it, so none of its sections leaves the site", async () => {
    await retireOffTopicPages({ now: AT });
    const update = db.rows("opportunities").find((o) => o.family === "improve" && o.target_ref === A);
    db.seed("drafts", [...db.rows("drafts"), { ...READY, id: "dB2", opportunity_id: "oB", state: "published", body_md: `${B_BODY}\n\n## Annual billing\n\nTwo months free.` }, { ...READY, id: "dM", opportunity_id: update!.id, body_md: withMerged(A_BODY, [B_BODY]), meta: { pack: { live: { merged: [{ url: B, draftId: "dB" }] } } } }]);
    db.seed("publications", [...db.rows("publications").map((p) => (p.id === "pB" ? { ...p, unpublished_at: "2026-11-17T07:00:00.000Z" } : p)), { site_id: "s1", destination: "hosted", delivery_state: "delivered", unpublished_at: null, id: "pB2", draft_id: "dB2", live_url: B, published_at: "2026-11-17T07:00:00.000Z" }]);

    expect(await publish({ draftId: "dM", destination: "hosted", by: { kind: "system", job: "publish/execute" }, at: AT, deps: OPEN_GUARDS })).toMatchObject({ ok: true, liveUrl: A });
    expect(db.rows("publications").find((p) => p.id === "pB2")).toMatchObject({ unpublished_at: null });
    expect(db.rows("publications").find((p) => p.id === "pB2")?.merged_into ?? null).toBeNull();
    expect(db.rows("drafts").find((d) => d.id === "dB2")?.state).toBe("published");
  });

  it.each([
    ["only a reason", reason({ unread: "no_credentials" }), read(120)],
    ["a property too new to read", reason({ unread: "property_new", indexed: true, lastCrawl: null }), read(120)],
  ])("does not merge a twin whose Google reading is %s, and names it as waiting", async (_, bReading, aReading) => {
    seed(bReading, aReading);
    const outcome = await retireOffTopicPages({ now: AT });

    expect(outcome.merged).toEqual([]);
    expect(outcome.twins).toContainEqual(expect.objectContaining({ why: "twin_waits_on_reading" }));
    expect(db.rows("publications").every((p) => p.unpublished_at === null)).toBe(true);
  });

  it.each([
    ["an update of one is in review", "in_review", undefined],
    ["a merge update of one stopped for review, so it is not planned and paid for again", "needs_attention", { shortfall: { kind: "due", cause: "merge" } }],
  ])("holds a pair while %s", async (_, state, evidence) => {
    db.seed("opportunities", [...db.rows("opportunities"), { ...row("oU", "ai visibility pricing"), status: "done", target_ref: B, ...(evidence === undefined ? {} : { evidence }) }]);
    db.seed("drafts", [...db.rows("drafts"), { id: "dU", site_id: "s1", opportunity_id: "oU", state, transitions: [], meta: {}, body_md: "" }]);
    const held = await retireOffTopicPages({ now: AT });
    expect([held.merged, held.twins.map((twin) => twin.why)]).toEqual([[], ["draft_in_review"]]);
  });

  it("merges the newer of a pair both measured at 0 impressions and 0 clicks into the older", async () => {
    seed(read(0, 0), read(0, 0));
    expect((await retireOffTopicPages({ now: AT })).merged).toEqual([{ liveUrl: A, into: B }]);
  });
});

describe("a failing live page Google shows", () => {
  const topic = (id: string, query: string) =>
    ({ id, family: "write", type: "answer_page", targetQuery: query, clusterKey: "ai visibility", ready: true, evidence: { family: "write" } }) as unknown as Opportunity;
  const page = (google: LiveTopicPage["google"]): LiveTopicPage => ({
    draftId: "d1", publicationId: "p1", hosted: true, liveUrl: `https://${HOST}/best-answer-engine-optimization-services`, opportunity: topic("o1", "best answer engine optimization services"),
    signals: { firstLive: new Date("2026-10-01"), publishedAt: new Date("2026-10-01"), verdicts: [], ranked: false, reads: 0 }, google,
  });
  const agencies = Array.from({ length: 6 }, (_, i) => ({ domain: `agency${i}.com`, title: `AEO Agency ${i}` }));
  const site = (pages: LiveTopicPage[]) =>
    ({ domain: HOST, brands: undefined, prompts: [], asked: [], business: { kind: "software" }, topTen: () => agencies, open: [topic("o2", "best ai visibility tools")], pages }) as unknown as LiveTopicSite;

  it("is refreshed at its own address, not retargeted to a ready topic of its cluster", () => {
    const shown = page({ impressions: 400, clicks: 1 });
    expect(liveTopicVerdict(shown, site([shown]), AT)).toMatchObject({ kind: "refresh", signals: expect.arrayContaining(["impressions"]) });
    const unseen = page({ impressions: 0, clicks: 0 });
    expect(liveTopicVerdict(unseen, site([unseen]), AT).kind).toBe("retarget");
  });

  it("is kept when nobody searches its comparison, and kept when another kind of business ranks for it, with or without a reading", () => {
    const old = { ...page({ impressions: 0, clicks: 0 }), liveUrl: "https://reachkit.app/reachkit-vs-profound", opportunity: topic("o1", "reachkit vs profound"), signals: { firstLive: new Date("2026-01-01"), publishedAt: new Date("2026-01-01"), verdicts: ["not_moving"], ranked: false, reads: 0 } };
    const at = (topTen: unknown) => ({ ...site([old]), domain: "reachkit.app", brands: { own: ["reachkit"], rivals: ["profound"], others: [] }, open: [], topTen: () => topTen }) as unknown as LiveTopicSite;
    expect(liveTopicVerdict(old, at(null), AT)).toEqual({ kind: "keeps" });
    expect([old, { ...old, google: null, hosted: false }].map((each) => liveTopicVerdict(each, at(agencies), AT))).toEqual([{ kind: "keeps" }, { kind: "keeps" }]);
  });
});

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

describe("live pairs a pass merges", () => {
  const page = (slug: string, query: string, impressions: number, type = "keyword_page", title?: string) =>
    ({ liveUrl: `https://${HOST}/${slug}`, hosted: true, title, opportunity: { ...readOpportunity(row(slug, query) as unknown as OpportunityRow), type, clusterKey: slug }, google: { impressions, clicks: 0 }, signals: { firstLive: new Date("2026-10-01"), publishedAt: new Date("2026-10-01") } }) as unknown as LiveTopicPage;

  it("merges one pair a pass, and the next at the next pass", () => {
    const [a, b, c] = [page("a", "a", 90), page("b", "b", 50), page("c", "c", 10)];
    const first = liveTwins([a, b, c], { joined: () => true });
    expect([first.merge.map(({ page }) => page.liveUrl), first.held.map((held) => [held.liveUrl, held.why])]).toEqual([[b.liveUrl], [[c.liveUrl, "one_merge_a_pass"]]]);
    expect(liveTwins([a, c], { joined: () => true }).merge.map(({ page }) => page.liveUrl)).toEqual([c.liveUrl]);
  });

  it("Production, 12 Dec: an alternatives page and a page titled as the alternatives to the same one rival are one question, whatever its type", () => {
    const panel = panelSite("savvycal.com").market!, rival = panel.rivals[0]!;
    const market = { ...panel, rivals: [{ ...rival, domain: "tryprofound.com", name: "Profound" }, { ...rival, domain: "otterly.ai", name: "Otterly" }] };
    const joined = livePairs(liveQuestion({ topTens: new Map(), market, brandTokens: [] }));
    const titled = page("profound-ai-visibility-tool", "profound ai visibility tool", 0, "keyword_page", "Profound Alternatives: How to Choose an AI Visibility Tool");
    const alternatives = page("profound-alternatives", "profound alternatives", 0, "comparison_page");
    expect([joined(alternatives, titled), joined(titled, alternatives), joined(page("otterly-alternatives", "otterly alternatives", 0, "comparison_page"), titled)]).toEqual([true, true, false]);
  });
});

describe("a planned page that is a live page's twin", () => {
  it("becomes that page's update, never one the customer holds, and is never a new page", () => {
    const open = { ...rowOf("x.com", { query: "ai visibility tool", status: "open", type: "keyword_page", fit: 3, volume: 300, ready: true }, 0), id: "A" };
    const live = { url: "https://x.com/ai-visibility-tool", publishedAt: new Date(PANEL_AT.getTime() - 60 * 86_400_000), row: readOpportunity({ ...open, id: "live", status: "done" }), declined: false };
    const week = (own: object) => choose({ rows: [open], fixRows: [], profile: panelSite("savvycal.com").profile, cited: [], topTens: new Map(), live: [{ ...live, ...own } as unknown as OwnLivePage], at: PANEL_AT, from: "2026-10-20", days: 4 });
    expect(week({}).committed.map((entry) => [entry.opportunityId, entry.set?.family])).toEqual([["A", "improve"]]);
    expect([week({ held: "edited" }).committed, week({ held: "edited" }).rejected]).toEqual([[], [{ opportunityId: "A", reason: "live_twin" }]]);
  });
});
