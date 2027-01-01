// scripts/pass/run.ts — `npm run pass -- --replay <scanId>` (SPEC §6): a stored weekly pass, its step after the report run again.
//
// `scripts/pass/snapshot/<first 8 of the scan id>.json` is one pass as production stored it (`scripts/pass/export.sql` says what it
// holds, `scripts/pass/assemble.mjs` how it is taken through the Supabase connector). Beside it, `<first 8>.live.json` holds the calls
// a `--live` run bought; a replay serves those too.
//
// A snapshot is taken after the pass, so what the pass changed is put back as it found it: the rivals, the brand volumes, the topics
// and the tracked prompts. What cannot be put back is said in the output, never guessed. Then production's own `finishWeekly` runs
// (`weekly.ts`).
//
// Every vendor and model call goes through the product's cost seam, which looks in `fetches` first, so a call the stored pass made
// costs nothing here. A rival or market conclusion whose evidence is the same report is answered with the pass's stored answer even
// where its key moved, and a keyword read from stored reads where every keyword it asks was read before. Anything else is refused;
// `--live` buys it, inside the cap.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { brandKeywords } from "@/lib/market/infer/demand";
import { parseStoredMarket } from "@/lib/market/infer/stored";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { parsePromptSet } from "@/lib/market/prompts/set";
import { readStoredReport } from "@/lib/scan/report";
import type { ScanStatus } from "@/lib/scan/store";
import { cents } from "../lib/money.mjs";
import { insertRows, psql, rebuild, waitForSchema } from "../local-run.mjs";
import { replayWeekly } from "./weekly";

export interface Options {
  root: string;
  site: string;
  scan: string;
  live: boolean;
  capCents: number;
}

type Row = Record<string, unknown>;

type FetchRow = {
  scan_id: string;
  source: string;
  cache_key: string;
  policy_version: number;
  cost_cents: number;
  reserved_cents: number;
  created_at: string;
  duration_ms: number | null;
  billed_cents?: number | string | null;
  payload: unknown;
};

interface Snapshot {
  scan: Row & { id: string; site_id: string; domain: string; tier: string; created_at: string; finished_at: string; cost_cents: number; report: unknown };
  site: Row & { id: string; domain: string; category: string | null; market: unknown; tracked_prompts: unknown };
  siteProfile: Row | null;
  siteProfileEdits: Row[];
  opportunities: (Row & { id: string; created_at: string; status: string; status_changed_at: string; target_query: string | null })[];
  drafts: Row[];
  destinations: Row[];
  otherScans: Row[];
  fetches: FetchRow[];
}

const RANKED = "dataforseo_labs/google/ranked_keywords";
const KEYWORDS = "dataforseo_labs/google/keyword_overview";
/** A conclusion whose evidence is the stored report itself: the pass's own
 *  answer stands where only the key around it moved. */
const SAME_QUESTION = new Set(["rival-inference", "market-inference", "market-terms"]);
const OWNER = "00000000-0000-4000-8000-000000001301";

const without = (row: Row, ...columns: string[]): Row => Object.fromEntries(Object.entries(row).filter(([column]) => !columns.includes(column)));
const short = (id: string): string => id.slice(0, 8);

// ── The snapshot, and the state the pass started from ──────────────────────
function readSnapshot(o: Options): { snapshot: Snapshot; bought: FetchRow[]; boughtFile: string } {
  const dir = path.join(o.root, "scripts/pass/snapshot");
  const file = path.join(dir, `${short(o.scan)}.json`);
  if (!existsSync(file)) {
    throw new Error(`No snapshot at ${file}. Export the pass first: scripts/pass/export.sql, then scripts/pass/assemble.mjs.`);
  }
  const snapshot = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
  if (snapshot.site.domain !== o.site) throw new Error(`${file} is a pass of ${snapshot.site.domain}, not of ${o.site}.`);
  if (snapshot.scan.tier !== "weekly") throw new Error(`${file} is a ${snapshot.scan.tier} pass; only a weekly pass is replayed.`);
  const boughtFile = path.join(dir, `${short(o.scan)}.live.json`);
  const bought = existsSync(boughtFile) ? (JSON.parse(readFileSync(boughtFile, "utf8")) as FetchRow[]) : [];
  return { snapshot, bought, boughtFile };
}

/**
 * The rivals as they stood before this pass's own change (D65): the ones it
 * added taken out, the ones it dropped put back. A dropped rival's record is
 * the newest earlier rival conclusion's, with the volume the market holds
 * for it. `null` where this pass changed nothing or a record is not held.
 */
function beforeOwnChange(snapshot: Snapshot, market: MarketConclusion): { rivals: MarketConclusion["rivals"]; note: string } | null {
  const change = (snapshot.site.market as { lastChange?: { scanId?: string; added?: { domain: string }[]; dropped?: string[] } } | null)?.lastChange;
  if (change === undefined || change === null || change.scanId !== snapshot.scan.id) return null;
  const added = new Set((change.added ?? []).map((r) => r.domain));
  const rivals = market.rivals.filter((r) => !added.has(r.domain));
  const earlier = snapshot.fetches
    .filter((f) => f.source === "rival-inference" && f.scan_id !== snapshot.scan.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  type Candidate = { name: string; basis: string; domain: string; reason: string; searchName?: string | null };
  for (const domain of change.dropped ?? []) {
    let found: Candidate | undefined;
    for (const row of earlier) {
      const candidates = ((row.payload as { value?: { candidates?: Candidate[] } } | null)?.value?.candidates ?? []) as Candidate[];
      found = candidates.find((c) => c.domain.toLowerCase().replace(/^www\./, "") === domain);
      if (found !== undefined) break;
    }
    if (found === undefined) return null;
    const basis = found.basis === "ai_answer" || found.basis === "ranks" ? found.basis : "same_job";
    const searchNames = [found.name.toLowerCase(), ...(found.searchName ? [found.searchName.toLowerCase()] : [])];
    const record = { domain, name: found.name, basis, reason: found.reason, searchNames: [...new Set(searchNames)] } as MarketConclusion["rivals"][number];
    const volume = Math.max(0, ...brandKeywords(record).map((keyword) => market.demand?.brands[keyword] ?? 0));
    rivals.push({ ...record, volume });
  }
  rivals.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const dropped = change.dropped ?? [];
  return { rivals, note: dropped.length === 0 ? "" : `; ${dropped.join(", ")} put back from the last conclusion that named it` };
}

const keywordsOf = (row: Pick<FetchRow, "cache_key">): string[] => (row.cache_key.split("|")[0] ?? "").split(",").filter(Boolean);

function startingState(snapshot: Snapshot): { site: Row; opportunities: Row[]; notes: string[] } {
  const notes: string[] = [];
  const { scan, site } = snapshot;
  const report = readStoredReport(scan.report);
  const stored = parseStoredMarket(site.market);
  const market = stored.current;
  const raw = { ...(site.market as { current?: Row; rivalsCheckedAt?: string } | null) };
  let current: Row | undefined = raw.current;
  let competitors: string[] | null = null;

  if (market !== null && current !== undefined) {
    // The rivals: as they stood before this pass changed them, where it did.
    const undone = beforeOwnChange(snapshot, market);
    if (undone !== null) {
      current = { ...current, rivals: undone.rivals };
      competitors = undone.rivals.map((rival) => rival.domain);
      notes.push(`the rivals start as they stood before this pass changed them (${undone.rivals.map((r) => r.name).join(", ")})${undone.note}`);
    } else notes.push("the rivals start in the order they are stored in now");

    // The brand volumes: without what this pass bought.
    const boughtHere = new Set(snapshot.fetches.filter((f) => f.scan_id === scan.id && f.source === KEYWORDS).flatMap(keywordsOf));
    const demand = current.demand as { brands?: Record<string, number>; searches?: unknown } | undefined;
    if (demand?.brands !== undefined && boughtHere.size > 0) {
      const brands = Object.fromEntries(Object.entries(demand.brands).filter(([keyword]) => !boughtHere.has(keyword)));
      current = { ...current, demand: { ...without(demand, "searches"), brands } };
      notes.push(`the brand volumes start without the ${boughtHere.size} keywords this pass bought`);
    }
  }

  // The tracked prompts: as the pass asked them.
  const set = parsePromptSet(site.tracked_prompts);
  const held = new Map(set.prompts.map((p) => [p.id, p]));
  const askedSet = report.prompts?.asked ?? [];
  const prompts = askedSet.length === 0 ? set.prompts : askedSet.map((p) => held.get(p.id) ?? { ...p, addedAt: set.rebuiltAt ?? "" });
  if (askedSet.length > 0) notes.push(`the tracked prompts start as the ${askedSet.length} this pass asked`);

  // The topics: without this pass's own, and open again where it changed them.
  const startedAt = Date.parse(scan.created_at);
  // A re-check dated in or after this pass is not one it started from.
  if (Date.parse(raw.rivalsCheckedAt ?? "") >= startedAt) {
    delete raw.rivalsCheckedAt;
    notes.push("the rivals' monthly re-check starts as not yet made");
  }
  const opportunities = snapshot.opportunities
    .filter((row) => Date.parse(row.created_at) < startedAt)
    .map((row) => (Date.parse(row.status_changed_at) >= startedAt ? { ...row, status: "open", status_changed_at: row.created_at } : row));
  const reopened = snapshot.opportunities.filter((row) => Date.parse(row.created_at) < startedAt && Date.parse(row.status_changed_at) >= startedAt);
  notes.push(
    `the topics start as the ${opportunities.length} held before the pass` +
      (reopened.length === 0 ? "" : `, with ${reopened.map((row) => `"${row.target_query ?? row.id}"`).join(", ")} open again`)
  );

  return {
    site: { ...site, ...(competitors === null ? {} : { competitors }), user_id: OWNER, market: { ...raw, current }, tracked_prompts: { ...(site.tracked_prompts as Row), prompts } },
    opportunities,
    notes,
  };
}

// ── The clock and the network ──────────────────────────────────────────────
/** The process's clock, moved to the pass's own time: a cache window and a
 *  thirty-day refresh are read as they were then. */
function moveClock(to: Date): void {
  const Real = Date;
  const offset = to.getTime() - Real.now();
  class Then extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(Real.now() + offset);
      else super(...(args as [number]));
    }
    static override now(): number {
      return Real.now() + offset;
    }
  }
  globalThis.Date = Then as DateConstructor;
}

/**
 * Every request the process makes. One to the local database goes through;
 * a cache lookup among them that finds no row is answered from the snapshot
 * where the rules above allow. One to anywhere else is a vendor or a model:
 * a replay refuses it, a live run lets it through while the cap holds.
 */
function watchNetwork(a: { o: Options; snapshot: Snapshot; bought: readonly FetchRow[]; spentLive: () => number }): void {
  const local = process.env.SUPABASE_URL ?? "";
  const real = globalThis.fetch;
  const own = a.snapshot.fetches.filter((f) => f.scan_id === a.snapshot.scan.id);
  let missed = "a call";
  const known = new Map<string, number>();
  for (const row of [...a.snapshot.fetches, ...a.bought]) {
    if (row.source !== KEYWORDS || !Array.isArray(row.payload)) continue;
    for (const keyword of keywordsOf(row)) known.set(keyword, 0);
    for (const entry of row.payload as { keyword: string; searchVolume: number }[]) known.set(entry.keyword, entry.searchVolume);
  }
  const answer = (rows: unknown): Response => new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });

  globalThis.fetch = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    if (!url.href.startsWith(local)) {
      if (!a.o.live) throw new Error(`replay: ${url.host} is not contacted (${missed} the stored pass did not make)`);
      if (a.spentLive() >= a.o.capCents) throw new Error(`live: the ${cents(a.o.capCents)} cap is spent; ${url.host} is not contacted`);
      return real(input, init);
    }
    const [source, key] = ["source", "cache_key"].map((name) => url.searchParams.get(name)?.replace(/^eq\./, ""));
    if (method !== "GET" || !url.pathname.endsWith("/fetches") || source === undefined || key === undefined) return real(input, init);
    const response = await real(input, init);
    const rows = (await response.clone().json().catch(() => null)) as unknown[] | null;
    if (rows !== null && rows.length > 0) return response;
    const sameQuestion = own.filter((f) => f.source === source);
    if (SAME_QUESTION.has(source) && sameQuestion.length === 1) return answer([{ payload: sameQuestion[0]!.payload, created_at: sameQuestion[0]!.created_at }]);
    const asked = key.split("|")[0]!.split(",").filter(Boolean);
    const payload = asked.filter((keyword) => (known.get(keyword) ?? 0) > 0).map((keyword) => ({ keyword, searchVolume: known.get(keyword)! }));
    if (source === KEYWORDS && !a.o.live && payload.length > 0 && asked.every((keyword) => known.has(keyword))) return answer([{ payload, created_at: a.snapshot.scan.finished_at }]);
    missed = source;
    return response;
  };
}

// ── The run ────────────────────────────────────────────────────────────────
export async function main(o: Options): Promise<number> {
  const { snapshot, bought, boughtFile } = readSnapshot(o);
  const { scan, site } = snapshot;
  const start = startingState(snapshot);

  console.log(`Pass ${short(scan.id)} of ${o.site} (${scan.tier}, ${scan.created_at.slice(0, 16).replace("T", " ")} UTC, stored cost ${cents(Number(scan.cost_cents))})`);
  console.log(o.live ? `Live: calls the stored pass did not make are bought, up to ${cents(o.capCents)}.` : "Replay: 0¢, nothing is bought and nothing leaves this box.");
  console.log("\nThe state it starts from");
  for (const note of start.notes) console.log(`  · ${note}`);

  rebuild(o.root);
  psql(`insert into public.users (id, email, plan_status) values ('${OWNER}', 'replay@example.com', 'active');`);
  const loadedAt = new Date().toISOString();
  // The snapshots carry columns the schema has since dropped.
  insertRows("sites", [without(start.site, "mode", "publishing_changed_at", "publishing_changed_by")]);
  if (snapshot.siteProfile !== null) {
    // The export leaves the logo's image out, so its type goes too, and the column since dropped.
    insertRows("site_profiles", [without(snapshot.siteProfile, "logo_type", "logo_source")]);
  }
  insertRows("site_profile_edits", snapshot.siteProfileEdits);
  insertRows("scans", snapshot.otherScans.map((row) => ({ ...without(row, "listing_category"), is_current: false })));
  insertRows("scans", [{ ...without(scan, "listing_category"), health: null }]);
  insertRows("opportunities", start.opportunities);
  insertRows("destinations", snapshot.destinations);
  const draftable = new Set(start.opportunities.map((row) => row.id));
  insertRows("drafts", snapshot.drafts.filter((row) => draftable.has(row.opportunity_id)));
  const cacheRows = [...snapshot.fetches, ...bought.map((row) => ({ ...row, scan_id: scan.id }))];
  insertRows("fetches", cacheRows.map((row) => (row.source === RANKED ? { ...row, payload: { total: (row.payload as Row).total, rows: (row.payload as Row).rows } } : row)));
  await waitForSchema();

  watchNetwork({ o, snapshot, bought, spentLive: () => Number(psql(`select coalesce(sum(cost_cents), 0) from public.fetches where created_at >= '${loadedAt}';`).trim()) });
  moveClock(new Date(scan.finished_at));

  // The pass's own lines are its log; the replay prints its findings below.
  const say = console.log;
  if (process.env.RK_PASS_VERBOSE === undefined) console.log = () => undefined;

  return replayWeekly({ live: o.live, root: o.root, site: o.site, siteId: site.id, scanId: scan.id, weekStart: String(scan.week_start), zone: String(site.timezone), status: scan.status as ScanStatus, loadedAt, boughtFile, kept: bought, say });
}
