// The test customer's paid work: the finished result our own site's rows already hold, written as the test customer's own.
// Our site's rows are read and never written. A result we do not hold ends the step and is named for the owner.
import { FAMILY_OF, type OpportunityType } from "@/lib/opportunities/types";
import { PREVIEW_HOST_SUFFIX, SITE_PROFILE } from "@/lib/config/constants";
import { dbAdmin, type Json, type Tables, type TablesInsert } from "@/lib/db";
import type { Drivers } from "@/lib/measure/score";
import { recordOpsEvent } from "@/lib/ops/events";
import { fromStored } from "@/lib/presentation/generated";
import { REPORT_VERSION, readStoredReport, type StoredReport, type Tier } from "@/lib/scan/report";
import { STAGES, asSummary, emitEnding, enterStage, exitStage, type StageName } from "@/lib/scan/stages";
import { storeCurrentReport, type ScanStatus } from "@/lib/scan/store";

/* eslint-disable local/no-select-star -- a copied row is read whole */

/** A row without the members that stay with the original. */
function without<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>;
}

/** Long enough for the progress screen to be seen moving. */
const STAGE_MS = 1_000;
/** Topics handed over a scan: a week of days. */
const WEEK = 7;

/** Says which step had no stored result, for the owner's page. */
export async function unstored(step: string, domain: string): Promise<void> {
  await recordOpsEvent("test_customer_unstored", domain, step.slice(0, 40));
}

const db = () => dbAdmin();

function held<T>(read: { data: T | null; error: { message: string } | null }): T {
  if (read.error !== null || read.data === null) throw new Error(`test customer: a stored result could not be read: ${read.error?.message}`);
  return read.data;
}

async function ownSiteId(): Promise<string | null> {
  return held(await db().from("sites").select("id").eq("domain", PREVIEW_HOST_SUFFIX).limit(1))[0]?.id ?? null;
}

/** Our finished scans this build can read, newest first. */
async function ownScans(siteId: string | null): Promise<{ id: string; created_at: string }[]> {
  if (siteId === null) return [];
  return held(await db().from("scans").select("id, created_at").eq("site_id", siteId).in("status", ["done", "degraded"]).eq("report->version", REPORT_VERSION).order("created_at", { ascending: false }).limit(2));
}

type Article = Tables<"drafts"> & { opportunities: Tables<"opportunities"> };

/** Our published new pages, one a search, newest first. */
async function ownArticles(): Promise<Article[]> {
  const siteId = await ownSiteId();
  if (siteId === null) return [];
  const rows = held(await db().from("drafts").select("*, opportunities!inner(*)").eq("site_id", siteId).eq("state", "published").eq("hard_rules_passed", true).not("body_md", "is", null).order("created_at", { ascending: false }).order("id").limit(WEEK * 6)) as Article[];
  const seen = new Set<string>();
  return rows.filter(({ opportunities: topic, meta }) => {
    const search = topic.target_query;
    if (search === null || seen.has(search) || FAMILY_OF[topic.type as OpportunityType] !== "write" || (meta as { correction?: unknown } | null)?.correction != null) return false;
    return seen.add(search);
  });
}

const OWN_HOST = new RegExp(`(?<![\\w.-])((?:[a-z0-9-]+\\.)*)${PREVIEW_HOST_SUFFIX.replace(".", "\\.")}(?![\\w-]|\\.[a-z])`, "gi");
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** Moves a stored value to the test customer: our address becomes its own, each id its new one, each instant as much later. */
export function movedTo(domain: string, a: { shiftMs?: number; ids?: Readonly<Record<string, string>> } = {}) {
  const text = (value: string): string => {
    if (a.shiftMs !== undefined && INSTANT.test(value)) return new Date(Date.parse(value) + a.shiftMs).toISOString();
    return (a.ids?.[value] ?? value).replace(OWN_HOST, `$1${domain}`);
  };
  const move = (value: unknown): unknown => {
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map(move);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, member]) => [text(key), move(member)]));
  };
  return <T>(value: T): T => move(value) as T;
}

/** The article's text for the test customer: a link to one of our own pages leads nowhere on its site, so it keeps its words alone. */
function articleText(body: string, domain: string): string {
  return movedTo(domain)(body).replace(/(?<!!)\[([^\]]*)\]\((https?:\/\/[^)\s]+)[^)]*\)/g, (link, words: string, url: string) => (new URL(url).hostname.endsWith(domain) ? words : link));
}

/** What a free scan's crawl would have found: its page cap of the pages checked. */
function asFree(issues: StoredReport["siteIssues"]): StoredReport["siteIssues"] {
  if (issues === null || issues.checkedPages === null || issues.checkedPages.length <= SITE_PROFILE.FREE_MAX_PAGES) return issues;
  const read = new Set(issues.checkedPages.slice(0, SITE_PROFILE.FREE_MAX_PAGES));
  return {
    ...issues,
    pagesChecked: read.size,
    checkedPages: [...read],
    stoppedBy: "page_cap",
    issues: issues.issues.map((issue) => {
      if (!issue.ran || issue.unit !== "pages" || issue.pages === null) return issue;
      const { ms, parts, ...rest } = issue;
      const kept = issue.pages.flatMap((page, i) => (read.has(page) ? [i] : []));
      return { ...rest, count: kept.length, over: read.size, pages: kept.map((i) => issue.pages![i]!), severity: kept.length === 0 ? "nothing_to_fix" : issue.severity, ...(ms === undefined ? {} : { ms: kept.map((i) => ms[i]!) }), ...(parts === undefined || kept.length < issue.count ? {} : { parts }) };
    }),
  };
}

/** The free report's page offer: the article that stands ready, as the scan's own card tells it. */
async function freePageFor(report: StoredReport): Promise<StoredReport["freePage"]> {
  const [{ freePageId, freePageOf }, [article]] = await Promise.all([import("@/lib/opportunities/free-page"), ownArticles()]);
  const card = freePageOf(report);
  if (article === undefined) return card;
  const { target_query, volume, proposed_slug, type } = article.opportunities;
  const slug = proposed_slug ?? article.id;
  return {
    opportunityId: freePageId(report.scanId, slug),
    title: fromStored("questions.wording", article.title ?? target_query!),
    slug: fromStored("opportunities.proposed_slug", slug),
    target: { keyword: target_query!, volume: volume ?? 0 },
    beats: card?.beats ?? null,
    format: type,
    totalPages: card?.totalPages ?? 1,
  };
}

/** Where `runScan` would measure: the stored scan, its stages told as they pass. The free and first scans take the older of our two
 *  newest, Monday's the newer, so the week between them is a real one. */
export async function storedScan(a: { scanId: string; domain: string; tier: Tier; siteId?: string; onStage?: (stage: StageName) => void | Promise<void> }): Promise<{ scanId: string; status: ScanStatus }> {
  const scans = await ownScans(await ownSiteId());
  const from = a.tier === "weekly" ? (scans.length > 1 ? scans[0] : undefined) : (scans[1] ?? scans[0]);
  if (from === undefined) {
    await unstored(`scan:${a.tier}`, a.domain);
    await (await import("@/lib/scan/stuck")).finishScanLeftRunning(a.scanId);
    await emitEnding(a.scanId, { kind: "no_report", stoppedReason: "failed" });
    return { scanId: a.scanId, status: "failed" };
  }
  const row = held(await db().from("scans").select("report, drivers, health, status, stage_events, site_id").eq("id", from.id).limit(1))[0]!;
  const move = movedTo(a.domain, { shiftMs: Date.now() - Date.parse(from.created_at), ids: { [from.id]: a.scanId, ...(a.siteId === undefined ? {} : { [row.site_id!]: a.siteId }) } });

  const told = new Map((row.stage_events as { stage?: string; summary?: unknown }[]).map((event) => [event.stage, event.summary]));
  for (const stage of STAGES) {
    await a.onStage?.(stage);
    await enterStage(a.scanId, stage);
    await new Promise((resolve) => setTimeout(resolve, STAGE_MS));
    await exitStage(a.scanId, stage, asSummary(move(told.get(stage))));
  }

  // A scan deleted meanwhile is given nothing back.
  if (held(await db().from("scans").select("id").eq("id", a.scanId).limit(1)).length === 0) return { scanId: a.scanId, status: "failed" };
  // The pages asked about are ours, and a free scan asks neither ChatGPT nor AI Mode.
  const { prompts, marketPrompts, ...stored } = without(readStoredReport(move(row.report)), "previous", "previousColumns", "finishingReads");
  const report: StoredReport = { ...stored, scanId: a.scanId, tier: a.tier, pageQuestions: null, ...(a.tier === "free" ? { siteIssues: asFree(stored.siteIssues) } : { ...(prompts === undefined ? {} : { prompts }), ...(marketPrompts === undefined ? {} : { marketPrompts }) }) };
  report.freePage = await freePageFor(report);
  await copyProfile(a.domain, move);
  if (a.siteId !== undefined) await copySite({ siteId: a.siteId, scanId: a.scanId, domain: a.domain, from: row.site_id!, first: a.tier !== "weekly" }, move);

  const done = await storeCurrentReport({ report, ...(a.siteId === undefined ? {} : { siteId: a.siteId }), drivers: row.drivers as unknown as Drivers, degraded: row.status === "degraded", costCents: 0 });
  if (a.siteId !== undefined) held(await db().from("scans").update({ health: move(row.health) }).eq("id", a.scanId).select("id"));
  const ended = report.stoppedReason;
  await emitEnding(a.scanId, ended === "failed" ? { kind: "no_report", stoppedReason: ended } : ended === "complete" ? { kind: "report", complete: true, stoppedReason: ended } : ended === "site_unreadable" ? { kind: "report", complete: false, stoppedReason: ended, refusal: null } : { kind: "report", complete: false, stoppedReason: ended });
  return done;
}

async function copyProfile(domain: string, move: ReturnType<typeof movedTo>): Promise<void> {
  const own = held(await db().from("site_profiles").select("*").eq("domain", PREVIEW_HOST_SUFFIX).limit(1))[0];
  if (own === undefined) return;
  // The logo's bytes go as they are.
  const { logo_image, logo_full_image, ...read } = own;
  held(await db().from("site_profiles").upsert({ ...move(read), domain, logo_image, logo_full_image }, { onConflict: "domain" }).select("domain"));
}

/** What a paid scan leaves beside its report: the market and tracked questions the site has none of, and a week's topics, each with its article. */
async function copySite(a: { siteId: string; scanId: string; domain: string; from: string; first: boolean }, move: ReturnType<typeof movedTo>): Promise<void> {
  const [own, site] = await Promise.all([a.from, a.siteId].map(async (id) => held(await db().from("sites").select("market, tracked_prompts").eq("id", id).limit(1))[0]!));
  const missing = { ...(site!.market === null ? { market: move(own!.market) } : {}), ...(site!.tracked_prompts === null ? { tracked_prompts: move(own!.tracked_prompts) } : {}) };
  if (Object.keys(missing).length > 0) held(await db().from("sites").update(missing).eq("id", a.siteId).select("id"));

  const has = new Set(held(await db().from("opportunities").select("target_query").eq("site_id", a.siteId)).map((topic) => topic.target_query));
  const topics = (await ownArticles()).map((article) => article.opportunities).filter((topic) => !has.has(topic.target_query)).slice(0, WEEK);
  if (topics.length === 0) return unstored("topics", a.domain);
  const rows = topics.map((topic): TablesInsert<"opportunities"> => ({
    ...move(without(topic, "id", "created_at", "status_changed_at")), site_id: a.siteId, scan_id: a.scanId, status: "open", stopped: false, ready: true, unready_reason: null, rest_until: null, planned_for: null, plan_place: null, plan_reason: null, plan_write_as: null,
  }));
  held(await db().from("opportunities").insert(rows).select("id"));
}

/** Where `generateDayPage` would write: the article our site published on the topic, as the date's draft. */
export async function storedPage(a: { siteId: string; site: { domain: string }; opportunity: { id: string; targetQuery: string | null }; publishDate: string }): Promise<{ ok: true; draftId: string } | { ok: false; because: "step_failed"; draftId: null; step: string }> {
  const article = (await ownArticles()).find((one) => one.opportunities.target_query === a.opportunity.targetQuery);
  if (article === undefined) {
    await unstored("article", a.site.domain);
    return { ok: false, because: "step_failed", draftId: null, step: "stored_article" };
  }
  const { supabaseGenerateStore } = await import("@/lib/generate/store");
  const move = movedTo(a.site.domain, { shiftMs: Date.now() - Date.parse(article.created_at), ids: { [article.site_id]: a.siteId, [article.opportunity_id]: a.opportunity.id } });
  // The marks of what became of our own copy stay with it.
  const meta = without((article.meta ?? {}) as Record<string, Json>, "first_edited_at", "last_saved_at");
  const store = supabaseGenerateStore();
  const draftId = await store.insertDraft({ site_id: a.siteId, opportunity_id: a.opportunity.id, state: "generating", title: article.title, body_md: articleText(article.body_md!, a.site.domain), grounded_fact: move(article.grounded_fact), attribution: article.attribution, scheduled_for: a.publishDate, meta: move(meta) });
  await store.patchDraft(draftId, { hard_rules_passed: true, claim_check: move(article.claim_check), rule_failures: move(article.rule_failures) });
  return { ok: true, draftId };
}

/** Where `writeLeadPage` would write: the article the free report offers. */
export async function storedLeadPage(report: StoredReport): Promise<{ written: true; title: string; markdown: string; card: StoredReport["freePage"] } | { written: false; refused: false }> {
  const article = (await ownArticles()).find((one) => one.opportunities.target_query === report.freePage?.target.keyword);
  if (article !== undefined) return { written: true, title: article.title ?? "", markdown: articleText(article.body_md!, report.domain), card: report.freePage };
  await unstored("free_page", report.domain);
  return { written: false, refused: false };
}
