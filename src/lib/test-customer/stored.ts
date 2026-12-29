// The test customer's paid work: the finished result our own site's rows already hold, written as the test customer's own.
// Our site's rows are read and never written. A result we do not hold ends the step and is named for the owner.
import { FAMILY_OF, type OpportunityType } from "@/lib/opportunities/types";
import { PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { dbAdmin, type Json, type Tables, type TablesInsert } from "@/lib/db";
import type { FirstPageBusiness, FirstPageInput, FirstPageResult, FirstPageStage } from "@/lib/first-page";
import { DEFAULT_LOCALE, localeOf } from "@/lib/locale/locales";
import { readSiteMarket, writeSiteMarket } from "@/lib/market/infer/stored";
import type { Drivers } from "@/lib/measure/score";
import { recordOpsEvent } from "@/lib/ops/events";
import { freePageOf } from "@/lib/opportunities/free-page";
import { storedSiteName } from "@/lib/site-profile/site-name";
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

/** Where `runScan` would measure: the stored scan, its stages told as they pass. The first scan takes the older of our two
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
  const stored = without(readStoredReport(move(row.report)), "previous", "previousColumns", "finishingReads");
  // The pages asked about are ours.
  const report: StoredReport = { ...stored, scanId: a.scanId, tier: a.tier, pageQuestions: null };
  report.freePage = freePageOf(report);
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

/** What a paid scan leaves beside its report: the market, competitors and tracked questions the site has none of, and a week's topics, each with its article. */
async function copySite(a: { siteId: string; scanId: string; domain: string; from: string; first: boolean }, move: ReturnType<typeof movedTo>): Promise<void> {
  const [own, site] = await Promise.all([a.from, a.siteId].map(readSiteMarket));
  // Setup stores a market with nothing concluded in it. A first conclusion is no change for a mail to tell, and what the owner chose in the walk stands.
  if (own?.stored.current && site?.stored.current === null && !site.stored.categoryOverridden) {
    await writeSiteMarket(a.siteId, { stored: { ...move(own.stored), area: site.stored.area, lastChange: null }, category: own.category, ...(site.stored.rivalsOverridden ? {} : { competitors: own.competitors }) }, site);
  }
  const [from] = held(await db().from("sites").select("tracked_prompts").eq("id", a.from).limit(1));
  held(await db().from("sites").update({ tracked_prompts: move(from!.tracked_prompts) }).eq("id", a.siteId).is("tracked_prompts", null).select("id"));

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

/** Where `firstPage` would write: our newest published page, as the free page of a website that has none on its question. */
export async function storedFirstPage(a: FirstPageInput, domain: string): Promise<FirstPageResult> {
  const siteId = await ownSiteId(), [article, ...others] = await ownArticles();
  if (siteId === null || article === undefined) {
    await unstored("free_page", domain);
    // Not `no_question`: that one asks its visitor, and no answer makes a page to copy.
    return { kind: "failed", reason: "stopped_by_check", why: "No finished page of our own to copy.", retry: "no", cents: 0 };
  }
  const [market, [profile]] = await Promise.all([readSiteMarket(siteId), db().from("site_profiles").select("site_name, pages_read").eq("domain", PREVIEW_HOST_SUFFIX).limit(1).then(held)]);
  const pages = profile?.pages_read ?? 0, question = article.opportunities.target_query!, nextQuestions = others.slice(0, 2).map((one) => one.opportunities.target_query!);
  const told = async (stage: FirstPageStage): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, STAGE_MS));
    await a.onStage(stage);
  };
  await told({ at: "reading", pages });
  await a.save({ version: 1 });
  await told({ done: "read", pages });
  if (a.upTo === "read") return { kind: "read", pages };

  const move = movedTo(domain);
  // One later question with its article's own fact, so the walk sends one weekly mail.
  const later = others.slice(2).map((one) => ({ question: one.opportunities.target_query!, fact: move(one.grounded_fact) as { passage?: string; url?: string } | null })).find((one) => one.fact?.passage !== undefined);
  const business: FirstPageBusiness = {
    name: (profile === undefined ? null : storedSiteName({ ...profile, domain })) ?? domain, domain, ...(localeOf(market?.country, market?.language) ?? DEFAULT_LOCALE), town: null, category: market?.category ?? "", sells: [], competitors: [...(market?.competitors ?? [])], tone: null,
  };
  await told({ done: "question", question, pagesChecked: pages });
  if (a.upTo === "question") return { kind: "question", question, nextQuestions, options: [question], business, cents: 0 };
  // No answer of ChatGPT's is stored as it was given, so the page stands beside none.
  await told({ done: "asked", chatgpt: null });
  await told({ done: "written" });
  await told({ done: "checked" });
  const { meta, fact } = move({ meta: without((article.meta ?? {}) as Record<string, Json>, "first_edited_at", "last_saved_at"), fact: article.grounded_fact as { passage?: string; url?: string } | null });
  const title = article.title ?? question, body = articleText(article.body_md!, domain);
  return {
    kind: "page",
    page: {
      question, nextQuestions, laterQuestions: later === undefined ? [] : [{ question: later.question, words: later.fact!.passage!, url: later.fact!.url ?? null }], chatgpt: null, title, description: typeof meta.description === "string" ? meta.description : "", bodyMarkdown: body, business, cents: 0, writtenAt: new Date().toISOString(),
      facts: fact?.passage === undefined ? [] : [{ text: fact.passage, url: fact.url ?? null }],
      missing: { show: false, texts: [] },
      draft: { title, body_md: body, meta, grounded_fact: fact, claim_check: move(article.claim_check), rule_failures: move(article.rule_failures), hard_rules_passed: true },
    },
  };
}
