// The re-score's store and queue in the database.
import { createHash } from "node:crypto";
import { AI_OVERVIEW_TEXT_MAX_CHARS } from "@/lib/config/constants";
import { everyRow } from "@/lib/db/rows";
import { OWN_FETCH_SOURCE } from "@/lib/measure/own-fetch";
import { AI_ANSWER_SOURCES } from "@/lib/vendors/dataforseo/types";
import { deployedFactsVersion, type RunRecord } from "./derivation";
import { checked, factsLoader } from "./fetch-facts";
import { homeReadsFor, type HomeReadRow, type StoredRead } from "./home-reads";
import { livePagesAt, oursPicked, type OwnReadRow, type OwnReads } from "./own-reads";
import type { RescoreQueue, RescoreRequest, RescoreStore, StoredSiteRow } from "./rescore-port";
import type { ScanStatus } from "./store";
import type { Json } from "@/lib/db";

async function adminClient() {
  const { dbAdmin } = await import("@/lib/db");
  return dbAdmin();
}

/** The database, through `dbAdmin()` imported at the call: a static import
 *  would put a database client on every graph this module is on. `facts`
 *  is the version the stored facts are trusted at; with none, every read's
 *  facts are derived from its payload and none is kept. */
export function databaseRescore(client: typeof adminClient = adminClient, facts: string | null = deployedFactsVersion()): RescoreQueue & RescoreStore {
  const bytes = { read: 0, refresh: 0 };
  const got = <T>(result: Parameters<typeof checked<T>>[0], refresh = false): T => {
    const data = checked(result);
    const n = JSON.stringify(data ?? null).length;
    bytes.read += n;
    if (refresh) bytes.refresh += n;
    return data;
  };
  const ownFetches = (db: Awaited<ReturnType<typeof client>>) => db.from("fetches").select("id, cache_key, created_at").eq("source", OWN_FETCH_SOURCE);
  // One loader for the run: the home and own-page lookups share it, so no row is asked for twice.
  const factsById = factsLoader(client, facts, got);
  return {
    readBytes: () => ({ ...bytes }),
    async scoredSites() {
      const db = await client();
      const rows = got(await everyRow(() => db.from("sites").select("id, user_id, is_test").order("id")));
      const { accountsWithAccess } = await import("@/lib/account/billing");
      const paying = await accountsWithAccess([...new Set(rows.flatMap((s) => (s.is_test ? [] : [s.user_id])))], new Date());
      return new Set(rows.flatMap((s) => (s.is_test || paying.has(s.user_id) ? [s.id] : [])));
    },
    async scans(siteIds) {
      const db = await client();
      const rows = got(
        await everyRow((part) => db.from("scans").select("id, domain, created_at, status, site_id").in("site_id", part).not("report", "is", null).order("created_at").order("id"), siteIds)
      );
      // A site's scans come back together and oldest first, so the last finished pass kept for each site is its newest.
      const newest = new Map(rows.flatMap((s) => (s.status === "failed" ? [] : [[s.site_id, s.id] as const])));
      return rows.map((s) => ({
        id: s.id,
        domain: s.domain,
        createdAt: s.created_at,
        siteId: s.site_id,
        isCurrent: newest.get(s.site_id) === s.id,
      }));
    },
    async report(scan) {
      const db = await client();
      // One report a statement, by key and as text: a heavy one is unpacked once, and its checksum is taken here.
      const row = got(await db.from("scans").select("status, score, drivers, report::text").eq("id", scan.id))[0];
      if (row === undefined || row.report === null) return null;
      return { ...scan, status: row.status as ScanStatus, score: row.score, drivers: row.drivers, md5: createHash("md5").update(row.report).digest("hex"), report: JSON.parse(row.report) as unknown };
    },
    async homeReads(domain, onPageAt) {
      const db = await client();
      const rows = (got(await db.from("fetches").select("id, source, created_at, read_at:payload->readAt").in("source", ["egress.safeFetch", "on_page/instant_pages"]).eq("cache_key", `https://${domain}/`)) ?? []) as HomeReadRow[];
      const byId = new Map(rows.map((r) => [r.id, r] as const));
      const load = async (ids: readonly string[]): Promise<StoredRead[]> => {
        const found = await factsById(ids);
        return ids.flatMap((id) => {
          const row = byId.get(id)!;
          const f = found.get(id);
          return f === undefined ? [] : [{ source: row.source, created_at: row.created_at, facts: f }];
        });
      };
      return onPageAt === undefined ? load(rows.map((r) => r.id)) : homeReadsFor(rows, onPageAt, load);
    },
    async sites() {
      const db = await client();
      const rows = got(await everyRow(() => db.from("sites").select("id, domain, category, competitors, market").order("id")));
      return rows.flatMap((s) => (s.domain === null ? [] : [{ ...s, competitors: s.competitors ?? [] } as StoredSiteRow]));
    },
    async profiles(domains) {
      const db = await client();
      return got(await everyRow((part) => db.from("site_profiles").select("domain, site_name, home_title:inventory->0->>title").in("domain", part).order("domain"), domains));
    },
    async ownReads(scan) {
      const db = await client();
      const own = got(await ownFetches(db).eq("scan_id", scan.id).order("created_at", { ascending: true })) ?? [];
      if (scan.siteId === null || own.length === 0) return { own: [], ours: [], oursReads: [] };
      const publications = got(
        await db
          .from("publications")
          .select("live_url, published_at, unpublished_at")
          .eq("site_id", scan.siteId)
          .not("live_url", "is", null)
      );
      const ours = livePagesAt(publications ?? [], scan.createdAt);
      const rows = ours.length === 0 ? [] : got(await everyRow((part) => ownFetches(db).in("cache_key", part).order("id"), ours));
      const picked = new Set(oursPicked(rows, own));
      const found = await factsById([...own.map((r) => r.id), ...picked]);
      const asRead = (r: OwnReadRow) => {
        const f = found.get(r.id);
        return f === undefined ? [] : [{ url: r.cache_key, created_at: r.created_at, facts: f }];
      };
      return { own: own.flatMap(asRead), ours, oursReads: rows.filter((r) => picked.has(r.id)).flatMap(asRead) } satisfies OwnReads;
    },
    async answers(scanId, keep) {
      const db = await client();
      const sources = Object.values(AI_ANSWER_SOURCES);
      // The keys first where only some are kept: a payload is detoasted only for an answer that is read.
      const ids = keep === undefined ? null : (got(await db.from("fetches").select("id, cache_key").eq("scan_id", scanId).in("source", sources)) ?? []).filter((r) => keep(r.cache_key)).map((r) => r.id);
      if (ids !== null && ids.length === 0) return [];
      const answers = db.from("fetches").select("source, cache_key, payload");
      const rows = got(await (ids === null ? answers.eq("scan_id", scanId).in("source", sources) : answers.in("id", ids)));
      return (rows ?? []).map((r) => {
        const answer = (Array.isArray(r.payload) ? r.payload[0] : null) as { text?: unknown; citedUrls?: unknown } | null;
        return {
          source: r.source,
          key: r.cache_key,
          text: typeof answer?.text === "string" ? answer.text.slice(0, AI_OVERVIEW_TEXT_MAX_CHARS) : null,
          whole: typeof answer?.text === "string" ? answer.text : null,
          citedUrls: Array.isArray(answer?.citedUrls) ? (answer.citedUrls as string[]) : null,
        };
      });
    },
    async writeScan(w) {
      const { writeRescored } = await import("./store");
      return writeRescored(await client(), w);
    },
    async writeSite(w) {
      checked(await (await client()).from("sites").update({ market: w.market as Json, competitors: [...w.competitors], ...(w.category === undefined ? {} : { category: w.category }) }).eq("id", w.id).eq("competitors", JSON.stringify(w.was)));
    },
    async writeProfileName(w) {
      const rows = checked(await (await client()).from("site_profiles").update({ site_name: w.to }).eq("domain", w.domain).eq("site_name", w.from).select("domain"));
      return (rows ?? []).length === 1;
    },
    async claim(at) {
      const db = await client();
      const waiting = checked(
        await db
          .from("rescore_runs")
          .select("id")
          .is("started_at", null)
          .order("requested_at", { ascending: true })
          .limit(1)
      );
      const next = waiting?.[0];
      if (next === undefined) return null;
      const claimed = checked(
        await db
          .from("rescore_runs")
          .update({ started_at: at.toISOString() })
          .eq("id", next.id)
          .is("started_at", null)
          .select("id, mode, auto")
      );
      return (claimed?.[0] ?? null) as RescoreRequest | null;
    },
    async runs() {
      const db = await client();
      const rows = checked(
        await everyRow(() => db.from("rescore_runs").select("id, mode, derivation, requested_at, finished_at, error, held, scans_unreadable").order("requested_at", { ascending: true }).order("id"))
      );
      return (rows ?? []).map((r) => ({
        mode: r.mode as RunRecord["mode"],
        derivation: r.derivation,
        requestedAt: r.requested_at,
        finishedAt: r.finished_at,
        error: r.error,
        held: r.held,
        unreadable: r.scans_unreadable,
      }));
    },
    async ask(mode, at) {
      checked(await (await client()).from("rescore_runs").insert({ mode, auto: true, requested_at: at.toISOString() }));
    },
    async answer(id, answer, o) {
      checked(
        await (await client())
          .from("rescore_runs")
          .update({
            finished_at: new Date().toISOString(),
            rescored_by: o.version,
            scans_read: answer.scansRead,
            scans_changed: answer.scansChanged,
            sites_moved: answer.sitesMoved,
            scans_written: answer.scansWritten,
            scans_left: answer.scansLeft,
            scans_unreadable: answer.scansUnreadable,
            stale_scans: [...answer.stale],
            derivation: o.derivation ?? null,
            held: answer.held,
            summary: answer.summary,
            error: null,
          })
          .eq("id", id)
      );
    },
    async failed(error, derivation) {
      checked(
        await (await client()).from("rescore_runs").update({ finished_at: new Date().toISOString(), error, derivation }).not("started_at", "is", null).is("finished_at", null)
      );
    },
  };
}
