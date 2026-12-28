// BUILD §7 — the opportunity engine's store in Postgres (`port.ts`).
import { AsyncLocalStorage } from "node:async_hooks";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { reportOrNone, siteScan, type StoredReport } from "@/lib/scan/report";
import { linkBackOf, type Evidence, type Opportunity, type OpportunityType, type PlanReason } from "./types";
import { DAY_MS, siteZone } from "@/lib/scan/weekly/week";
import { dbAdmin, type Json, type TablesInsert, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { moveRow, supplyChanged, updateRow } from "./client";
import { topTenRowsOf, topTensOf } from "./cluster";
import type { OpportunityStore } from "./port";
import type { JudgedVersion } from "./rank/kinds";
import { COLUMNS, dismissedSearchesOf, readOpportunity, storedRow, type OpportunityRow } from "./row";

/** Postgres' unique-violation class. The partial unique index raises it,
 *  and it is the one error this module reports as an outcome. */
const UNIQUE_VIOLATION = "23505";

/** The engine's own record as the column takes it: its dates are stored as ISO strings, which `Json` cannot say. */
const asJson = (record: Evidence | PlanReason) => record as unknown as NonNullable<Json>;

/** Rows by id in one read; an id with no row is left out. */
async function rowsById(ids: readonly string[]): Promise<OpportunityRow[]> {
  const { data, error } = await dbAdmin().from("opportunities").select(COLUMNS).in("id", [...ids]);
  if (error) throw new Error(`opportunities.byIds: ${error.message}`);
  return (data ?? []).map(storedRow);
}

export function supabaseOpportunityStore(): OpportunityStore {
  return {
    async insert(row) {
      // `effort` is not null in the database and nothing reads it.
      const { data, error } = await dbAdmin().from("opportunities").insert({ ...row, effort: 0 } as unknown as TablesInsert<"opportunities">).select(COLUMNS);
      if (error) {
        if (error.code === UNIQUE_VIOLATION) return { outcome: "duplicate" };
        throw new Error(`opportunities.insert: ${error.message}`);
      }
      const created = data?.[0];
      if (!created) throw new Error("opportunities.insert: the insert returned no row");
      supplyChanged(created.site_id);
      return { outcome: "created", row: storedRow(created) };
    },

    async openRankable(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select(COLUMNS).eq("site_id", siteId)
        .eq("status", "open").neq("family", "fix").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.openRankable: ${error.message}`);
      return (data ?? []).map(storedRow).filter((row) => linkBackOf(row) === null);
    },

    async countUnused(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select("id, type, target_query")
        .eq("site_id", siteId).eq("status", "open").eq("ready", true).neq("family", "fix");
      if (error) throw new Error(`opportunities.countUnused: ${error.message}`);
      return (data ?? []).length;
    },

    async clusterable(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select(COLUMNS).eq("site_id", siteId)
        .in("status", ["open", "queued", "done"]).neq("family", "fix").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.clusterable: ${error.message}`);
      return (data ?? []).map(storedRow);
    },

    async draftedOpportunityIds(siteId) {
      const { data, error } = await dbAdmin().from("drafts").select("opportunity_id").eq("site_id", siteId);
      if (error) throw new Error(`opportunities.draftedOpportunityIds: ${error.message}`);
      return new Set((data ?? []).flatMap((draft) => draft.opportunity_id ?? []));
    },

    async liveOpportunityIds(siteId) {
      const { data, error } = await dbAdmin().from("publications").select("published_at, drafts(opportunity_id)")
        .eq("site_id", siteId).not("published_at", "is", null).not("live_url", "is", null).is("unpublished_at", null).order("published_at", { ascending: false });
      if (error) throw new Error(`opportunities.liveOpportunityIds: ${error.message}`);
      return new Map((data ?? []).flatMap((page) => (page.drafts?.opportunity_id == null ? [] : [[page.drafts.opportunity_id, new Date(page.published_at)] as const])));
    },

    async siteZone(siteId) {
      const { readSiteZone } = await import("@/lib/scan/weekly/store");
      return siteZone(await readSiteZone(siteId));
    },

    async draftedPages(siteId, limit) {
      const { data, error } = await dbAdmin()
        .from("drafts")
        .select(`scheduled_for, state, title, written_as:meta->>contentType, next_from:meta->>next_from, opportunities(${COLUMNS})`)
        .eq("site_id", siteId)
        // A descending order puts a row with no date first.
        .not("scheduled_for", "is", null)
        .order("scheduled_for", { ascending: false })
        .limit(limit);
      if (error) throw new Error(`opportunities.draftedPages: ${error.message}`);
      return (data ?? []).flatMap((draft) =>
        draft.scheduled_for === null || draft.opportunities === null
          ? []
          : [{ date: draft.scheduled_for, state: draft.state, title: draft.title, writtenAs: draft.written_as ?? null, nextFrom: draft.next_from ?? null, row: storedRow(draft.opportunities) }]
      );
    },

    async draftsOnTopics(siteId) {
      const { data, error } = await dbAdmin()
        .from("drafts")
        .select(`id, created_at, state, transitions, rivals:meta->pack->business->rivals, claims:meta->pack->claims, products:meta->pack->products, searches:meta->pack->target->searches, opportunities(${COLUMNS})`)
        .eq("site_id", siteId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(`opportunities.draftsOnTopics: ${error.message}`);
      const { draftOnTopic } = await import("./drafted");
      return (data ?? []).flatMap((d) => (d.opportunities === null ? [] : [draftOnTopic(d, readOpportunity(storedRow(d.opportunities)))]));
    },

    async citedPages(siteId, at) {
      // Lazy: the weekly reader reaches the db and the report module.
      const [{ readPromptWindow }, { weekStartFor }, { readSiteZone }] = await Promise.all([
        import("@/lib/scan/weekly/prompts"),
        import("@/lib/scan/weekly/week"),
        import("@/lib/scan/weekly/store"),
      ]);
      const zone = await readSiteZone(siteId);
      if (zone === null) return [];
      const window = await readPromptWindow({ siteId, zone, weekStart: weekStartFor({ at, zone }) });
      return [...new Set(window.weeks.flatMap((week) => week.samples.flatMap((sample) => sample.ownUrls)))];
    },

    async clustersAt(siteId, urls) {
      const { data, error } = await dbAdmin()
        .from("publications")
        .select("live_url, drafts(opportunities(cluster_key))")
        .eq("site_id", siteId)
        .not("live_url", "is", null)
        .is("unpublished_at", null);
      if (error) throw new Error(`opportunities.clustersAt: ${error.message}`);
      const wanted = new Set(urls.map(canonicalUrl));
      const keys = (data ?? []).flatMap((row) => {
        const key = row.drafts?.opportunities?.cluster_key ?? null;
        if (key === null || row.live_url === null) return [];
        return wanted.has(canonicalUrl(row.live_url)) ? [key] : [];
      });
      return [...new Set(keys)];
    },

    async topTens(scanIds) {
      return new Map((await reportsOf(scanIds, "topTens")).flatMap((report) => [...topTensOf(report)]));
    },

    async topTenRows(scanIds) {
      return new Map((await reportsOf(scanIds, "topTenRows")).flatMap((report) => [...topTenRowsOf(report)].map(([query, read]) => [query, { at: new Date(report.created_at), ...read }] as const)));
    },

    async askedBeside(siteId, days) {
      const since = new Date(Date.now() - days * DAY_MS).toISOString();
      const { data, error } = await dbAdmin()
        .from("fetches")
        // The two lists only, from a stored SERP object or the vendor's one-row list: the rest of the SERP never leaves the database.
        .select("cache_key, created_at, paa:payload->peopleAlsoAsk, related:payload->relatedSearches, listedPaa:payload->0->peopleAlsoAsk, listedRelated:payload->0->relatedSearches")
        .or(`site_id.eq.${siteId},site_id.is.null`) // free-scan rows have no site_id yet; both use idx_fetches_site_day
        .like("cache_key", `%|site:${siteId}|paa`).gte("created_at", since);
      if (error) throw new Error(`opportunities.askedBeside: ${error.message}`);
      const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
      return (data ?? []).flatMap((row) => {
        const term = row.cache_key.split("|")[0] ?? "";
        return term === "" ? [] : [{ term, peopleAlsoAsk: strings(row.listedPaa ?? row.paa), related: strings(row.listedRelated ?? row.related), at: new Date(row.created_at) }];
      });
    },

    async dismissedSearches(siteId) {
      const { opsEvents } = await import("@/lib/ops/events");
      const [{ data, error }, passes] = await Promise.all([
        everyRow(() => dbAdmin().from("opportunities").select("id, target_query, volume, stopped, absorbed_queries, business_fit, family, title, subject:evidence->subject, apart:evidence->apart, uncovered:evidence->uncovered").eq("site_id", siteId).eq("status", "dismissed").neq("family", "fix").order("id")),
        // Each pass's ledger names what it merged and into what; one that cannot be read leaves every topic dismissed.
        opsEvents("supply_pass", { siteId }).catch(() => []),
      ]);
      if (error) throw new Error(`opportunities.dismissedSearches: ${error.message}`);
      return dismissedSearchesOf((data ?? []).map(({ subject, apart, uncovered, ...row }) => ({ ...row, evidence: { subject: subject ?? undefined, apart: apart ?? undefined, uncovered: uncovered ?? undefined } })), passes.flatMap((pass) => pass.read ?? []));
    },

    setCluster: (opportunityId, clusterKey, absorbedQueries) => updateRow("setCluster", opportunityId, { cluster_key: clusterKey, absorbed_queries: [...absorbedQueries] }),

    async lastStatusChangeAt(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select("status_changed_at")
        .eq("site_id", siteId).neq("family", "fix").order("status_changed_at", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.lastStatusChangeAt: ${error.message}`);
      const at = data?.[0]?.status_changed_at;
      return at === undefined ? null : new Date(at);
    },

    async latestCompletedScanAt(siteId, except) {
      const completed = dbAdmin().from("scans").select("created_at").eq("site_id", siteId).in("status", ["done", "degraded"]);
      const { data, error } = await (except === undefined ? completed : completed.neq("id", except)).order("created_at", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.latestCompletedScanAt: ${error.message}`);
      const at = data?.[0]?.created_at;
      return at === undefined ? null : new Date(at);
    },

    byId: async (opportunityId) => (await rowsById([opportunityId]))[0] ?? null,
    byIds: rowsById,

    async openFixPages(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select(COLUMNS)
        .eq("site_id", siteId).eq("status", "open").eq("type", "fix_page").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.openFixPages: ${error.message}`);
      return (data ?? []).map(storedRow);
    },

    setFitBand: (opportunityId, band) => updateRow("setFitBand", opportunityId, { fit_band: band }),

    setVolume: (opportunityId, volume, evidence) => updateRow("setVolume", opportunityId, { volume, evidence: asJson(evidence) }),

    setEvidence: (opportunityId, evidence, title) => updateRow("setEvidence", opportunityId, { evidence: asJson(evidence), ...(title === undefined ? {} : { title }) }),

    async rejudgeOpen(siteId) {
      const { error } = await dbAdmin().from("opportunities").update({ business_fit: null }).eq("site_id", siteId).eq("status", "open").neq("family", "fix");
      if (error) throw new Error(`opportunities.rejudgeOpen: ${error.message}`);
    },

    setBusinessFit: (opportunityId, fit, source, pageType) => updateRow("setBusinessFit", opportunityId, { business_fit: fit, source, page_type: pageType }),

    async marketFor(siteId, a) {
      const { readSiteMarket } = await import("@/lib/market/infer/stored");
      const site = await readSiteMarket(siteId);
      // SPEC §6: the knowledge base beside it. A read that fails is `null` (`readKnowledgeBase`
      // never throws).
      const { readKnowledgeBase, knowledgeDigest, quotedDigest } = await import("@/lib/site-profile/knowledge/read");
      const base = site == null ? null : await readKnowledgeBase({ siteId, domain: site.domain });
      const knowledge = base === null ? null : a?.quoted ? await quotedDigest(siteId, knowledgeDigest(base)) : knowledgeDigest(base);
      // SPEC §6: topics are derived from the market's searched terms and the founder's own answer
      // about who buys, so a label nobody searches never reaches a page's subject.
      const current = site?.stored.current ?? null;
      const { spokenMarket } = await import("@/lib/market/infer/terms");
      const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
      const buyers = current === null ? null : await readBusinessEdits(siteId).then((edits) => edits.answers.buyers ?? null).catch(() => null);
      const market = current === null ? null : spokenMarket(current, buyers);
      return { market, competitors: site?.competitors ?? [], knowledge, area: site?.stored.area?.place ?? null, adoptedAt: site?.stored.adoptedAt ?? null };
    },

    async commitPlan(siteId, entries, keepAfter) {
      const placed = dbAdmin()
        .from("opportunities")
        .update({ plan_place: null, planned_for: null, plan_write_as: null, plan_reason: null })
        .eq("site_id", siteId)
        .not("plan_place", "is", null);
      const cleared = await (keepAfter === undefined ? placed : placed.or(`planned_for.is.null,planned_for.lte.${keepAfter}`));
      if (cleared.error) throw new Error(`opportunities.commitPlan: ${cleared.error.message}`);
      for (const entry of entries) {
        const { error } = await dbAdmin()
          .from("opportunities")
          .update({ plan_place: entry.place, planned_for: entry.plannedFor, plan_write_as: entry.writeAs, plan_reason: asJson(entry.reason), ...(entry.set as unknown as TablesUpdate<"opportunities"> | undefined) })
          .eq("id", entry.opportunityId)
          .eq("site_id", siteId);
        if (error) throw new Error(`opportunities.commitPlan: ${error.message}`);
      }
    },

    async plannedRows(siteId) {
      const { data, error } = await dbAdmin().from("opportunities").select(COLUMNS)
        .eq("site_id", siteId).not("plan_place", "is", null).order("plan_place", { ascending: true });
      if (error) throw new Error(`opportunities.plannedRows: ${error.message}`);
      return (data ?? []).map(storedRow);
    },
    async weeklyCommit(siteId) {
      const { data, error } = await dbAdmin().from("scans").select("week_start")
        .eq("site_id", siteId).eq("tier", "weekly").not("week_start", "is", null).in("status", ["done", "degraded"]).order("week_start", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.weeklyCommit: ${error.message}`);
      return data?.[0]?.week_start ?? null;
    },
    claimRecommit: async (siteId, date) => (await import("@/lib/ops/events")).claimOpsEvent("week_recommitted", siteId, date, date),
    footprintOpened: async (siteId) => (await import("@/lib/ops/events")).opsEventHeld("market_footprint", siteId, "open"),
    researchHeld: async (siteId, rows, now) => (await import("@/lib/generate/research-queue")).researchHeld(siteId, rows, now),
    freePageSearch: async (siteId) => (await import("@/lib/mail/leads/store")).freePageSearch(siteId),
    async freePageLive(siteId) {
      const held = await (await import("@/lib/free-page/live")).pageOnOwnSite(siteId);
      if (held === null) return null;
      const [row] = await rowsById([held.topicId]);
      // Under the title it was written with: the customer may have given theirs another.
      return row === undefined ? null : { url: "", publishedAt: new Date(row.created_at), row: readOpportunity(row), title: held.page.title, markdown: held.page.draft.body_md ?? "" };
    },
    openFootprint: async (siteId, row) => void (await (await import("@/lib/ops/events")).claimOpsEvent("market_footprint", siteId, "open", row)),

    setReadiness: (opportunityId, reason) => updateRow("setReadiness", opportunityId, { ready: reason === null, unready_reason: reason }),

    async judgedVersions(siteId) {
      const [live, judged] = await Promise.all([
        dbAdmin().from("publications")
          .select("id, live_url, published_at, drafts(written_as:meta->>contentType, opportunities(type, target_query, evidence))")
          .eq("site_id", siteId).not("published_at", "is", null).not("live_url", "is", null).is("unpublished_at", null).order("published_at", { ascending: true }),
        everyRow(() => dbAdmin().from("page_verdicts").select("id, publication_id, week_start, verdict").eq("site_id", siteId).order("week_start", { ascending: false }).order("id")),
      ]);
      const error = live.error ?? judged.error;
      if (error) throw new Error(`opportunities.judgedVersions: ${error.message}`);
      // Newest week first, so the first row of each version is its latest.
      const latest = new Map<string, JudgedVersion["latest"]>();
      for (const row of judged.data ?? []) if (!latest.has(row.publication_id)) latest.set(row.publication_id, { week: row.week_start, verdict: row.verdict } as JudgedVersion["latest"]);
      return (live.data ?? []).flatMap(({ id, live_url: url, published_at: publishedAt, drafts }) => {
        const o = drafts?.opportunities;
        return o == null ? [] : [{ url: url!, row: { type: o.type as OpportunityType, targetQuery: o.target_query, evidence: o.evidence as Evidence | null }, latest: latest.get(id) ?? null, publishedAt, writtenAs: drafts?.written_as ?? null }];
      });
    },

    markDone: (opportunityId) => updateRow("markDone", opportunityId, { status: "done" }),

    markQueued: (opportunityId) => moveRow("markQueued", opportunityId, { status: "queued" }, ["open"]),

    reopenIfQueued: (opportunityId) => updateRow("reopenIfQueued", opportunityId, { status: "open" }, ["queued"]),

    markDismissed: (opportunityId, a) =>
      updateRow("markDismissed", opportunityId, { status: "dismissed", ...(a?.stopped ? { stopped: true } : {}) }, ["open", "queued"]),

    stopUnwritten: (opportunityId) => moveRow("stopUnwritten", opportunityId, { status: "dismissed", stopped: true }, ["open", "dismissed"]),

    rest: (opportunityId, until) =>
      updateRow("rest", opportunityId, { status: "open", rest_until: until.toISOString(), ready: false, unready_reason: "resting" }, ["open", "queued"]),

    async hostedHostFor(siteId) {
      const { data, error } = await dbAdmin()
        .from("destinations")
        .select("hostname")
        .eq("site_id", siteId).eq("kind", "hosted").is("deleted_at", null)
        .limit(1);
      if (error) throw new Error(`opportunities.hostedHostFor: ${error.message}`);
      return data?.[0]?.hostname ?? null;
    },

    hostedOwnPages: (siteId) => import("@/lib/publish/destinations/hosted/store").then((m) => m.hostedOwnPagesOfSite(siteId)).catch(() => ({ host: "", slugs: [] })),

    async knownContentNear(a) {
      try {
        const { knownContentNear } = await import("@/lib/known-content");
        return await knownContentNear(a);
      } catch {
        // Nothing is covered, rather than everything refused: see the
        // interface's own note.
        return [];
      }
    },

    async refreshKnownContent(a) {
      try {
        const { refreshKnownContentFor } = await import("@/lib/known-content");
        await refreshKnownContentFor(a);
      } catch {
        // `refreshKnownContentFor` logs what it could not read; a pass does
        // not fail because of it.
      }
    },

    refreshPages: async (siteId) => (await import("./refresh")).ownLivePages(siteId),

    inventoryFor: (domain) => import("@/lib/site-profile/store").then(async (m) => (await m.readSiteProfile(domain))?.inventory ?? []).catch(() => []),

    async profileForSite(siteId) {
      const market = (await siteScan<{ market: StoredReport["market"] | null }>("market:report->market", siteId))?.market;
      return market == null || market.kind === "unmeasured" ? null : market.value.profile;
    },

    currentReport: currentReportOf,
  };
}

async function currentReportOf(siteId: string, only?: readonly (keyof StoredReport)[]): Promise<StoredReport | null> {
  if (only === undefined) return reportOrNone((await siteScan<{ report: unknown }>("report", siteId))?.report);
  return reportOrNone(await siteScan(["version", ...only].map((key) => `${key}:report->${key}`).join(", "), siteId));
}

let store: OpportunityStore | null = null;
/** A dry run's store for the calls inside it alone, so a concurrent request still writes through the real one. */
export const storeScope = new AsyncLocalStorage<OpportunityStore>();

/** Lazily constructed, so importing this module does not construct a database client. */
export function opportunityStore(): OpportunityStore {
  return storeScope.getStore() ?? (store ??= supabaseOpportunityStore());
}

/** One opportunity by id. */
export async function opportunityById(opportunityId: string): Promise<Opportunity | null> {
  const row = await opportunityStore().byId(opportunityId);
  return row === null ? null : readOpportunity(row);
}

/** The stored bought results of the scans, oldest first, so a later scan's top ten wins; only `topTens` joins on the page questions, so only it reads them. */
async function reportsOf(scanIds: readonly string[], what: "topTens" | "topTenRows") {
  if (scanIds.length === 0) return [];
  const { data, error } = await dbAdmin().from("scans").select(what === "topTens" ? "questions:report->questions, serps:report->serps, pageQuestions:report->pageQuestions, created_at" : "questions:report->questions, serps:report->serps, created_at").in("id", [...scanIds]).order("created_at", { ascending: true });
  if (error) throw new Error(`opportunities.${what}: ${error.message}`);
  return (data ?? []) as unknown as (Parameters<typeof topTensOf>[0] & { created_at: string })[];
}
