// SPEC §7: whether a written version of a live page says anything its live version does not, whether a site is new, and
// whether each rival a `vs` topic names answers, each at 0¢.
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { opportunityById, type Opportunity } from "@/lib/opportunities";
import { opportunityStore } from "@/lib/opportunities/store";
import type { StoredReport } from "@/lib/scan/report";
import { targetSearches } from "./pipeline";
import { siteRulesOf } from "./pipeline/battery";
import { fold, rivalsOnlyVersus, type ContextPack } from "./pipeline/pack";
import { fetchBody } from "./pipeline/research";
import { writingMarket } from "./voice/market";
import { generateStore, type SiteFacts } from "./store";

type Meta = Record<string, unknown>;
// A fact's correction marks only its own version.
const metaOf = (meta: unknown): Meta => (typeof meta === "object" && meta !== null ? Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "correction")) : {});

/** SPEC §7, reason 1, a duplicate of a live page (owner, 2026-11-17 ~23:45): whether a written update adds anything over
 *  its live version. A `link` refresh never does; a committed `not_indexed` one does with three new sourced facts or one
 *  new question answered, and two cited pages, one read since its live version's date. One that adds nothing gives up its
 *  date, keeps its live version's, and never enters review, which would date it again. */
export async function addsOverLive(draftId: string): Promise<boolean> {
  const store = generateStore();
  const row = await store.draftById(draftId);
  const meta = metaOf(row?.meta), pack = meta.pack as ContextPack | undefined;
  const o = row === null ? null : await opportunityById(row.opportunity_id);
  const cause = (o?.evidence as { shortfall?: { cause?: unknown } } | undefined)?.shortfall?.cause;
  const live = pack?.live?.markdown ?? "", body = row?.body_md ?? "";
  const cited = pack?.claims.filter((claim) => body.includes(claim.url)) ?? [];
  const asked = (markdown: string): string[] => (markdown.match(/^#{2,3} .*\?\s*$/gm) ?? []).map(fold);
  const since = cause === "not_indexed" ? Date.parse(pack?.live?.datedAs ?? "") : 0;
  const substance = (cited.filter((claim) => !fold(live).includes(fold(claim.passage))).length >= 3 || asked(body).some((heading) => !asked(live).includes(heading))) && new Set(cited.map((claim) => claim.url)).size >= 2 && cited.some((claim) => Date.parse(claim.readAt) >= since);
  const adds = typeof meta.mendOf !== "string" && (o === null || !(o.type === "refresh_page" && (cause === "link" || cause === "unseen"))) && (cause !== "not_indexed" || substance);
  if (adds) return true;
  const datedAs = pack?.live?.datedAs;
  await store.patchDraft(draftId, { scheduled_for: null, meta: typeof meta.datedAs === "string" || datedAs === undefined ? meta : { ...meta, datedAs } });
  const { transition } = await import("@/lib/publish/machine");
  await transition(draftId, "needs_attention", { kind: "system", job: "draft/generate" }, { reason: "step_failed:adds" });
  return false;
}

/** A site none of whose live pages of ours has stood the refresh floor (owner, 2026-11-18): its pages are short by
 *  nature, and its shortfall is not shown. A read that fails reads as an established site, which shows it. */
export async function newSite(siteId: string, at: Date): Promise<boolean> {
  const pages = await opportunityStore().refreshPages(siteId).catch(() => null);
  return pages !== null && !pages.some((page) => page.held !== "taken_down" && pastRefreshFloor(page.publishedAt, at));
}

/** R31's rivals of a `vs` topic, as its pack names them: the domains a page on it must read first-hand. */
export function versusRivals(site: SiteFacts, report: StoredReport, o: Pick<Opportunity, "targetQuery" | "absorbedQueries" | "title">): string[] {
  const market = site.market === undefined ? null : writingMarket({ site: { category: site.category, competitors: site.rivals, stored: site.market }, reportCategory: "" }).market;
  const business = { name: siteRulesOf(site, report).businessName, domain: site.domain, category: "", byline: null, voice: null, market, rivals: site.rivals };
  return rivalsOnlyVersus({ target: { searches: targetSearches(o), question: o.title ?? "" }, business }).map((rival) => rival.domain);
}

/** The pack's `rival_evidence` stop at 0¢, before a topic's research is bought: each rival a `vs` topic names answers. */
export async function rivalsAnswer(day: { site: SiteFacts; report: StoredReport }, topic: Opportunity): Promise<boolean> {
  return !(await Promise.all(versusRivals(day.site, day.report, topic).map((domain) => fetchBody(`https://${domain}/`)))).includes(null);
}
