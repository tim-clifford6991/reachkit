// The production re-score: every stored scan and site rival set read from the database, scored again by the deployed code (`rescoreScan`, `rehomeSite`),
// and the before and after written back. Every scoring, rival or market change reaches every stored scan at 0¢: only stored rows are downloaded,
// and each computation runs inside `offline`, so no vendor, model or site is reachable; the database is the only network, outside it.
// Each stored read is scored from its facts (`fetch-facts.ts`), a cache outside these writes.
// A dry run, or an apply its guard holds, writes the summary only. An apply writes each moved scan, and each of an older report version whole, through `rescore_scan`: only moved paths,
// the old report under `report.previous`, the stamps, and the checksum as guard, so a scan written since it was read is left alone and a second apply
// changes nothing. It raises on a change that did not land; the other scans are still written, and the run then ends with an error that counts the unwritten.
import { offline } from "@/lib/egress/offline";
import type { RivalConclusion } from "@/lib/market/infer/types";
import { promptSiteName } from "@/lib/market/prompts/names";
import { rewrittenSiteName, storedSiteName } from "@/lib/site-profile/site-name";
import { asksByItself, heldBecause, nextStep } from "./derivation";
import { measuredOf } from "./own-reads";
import { pageAnswerKeys } from "./page-rivals";
import { invalidateReport } from "./report-cache";
import { rehomeSite, type RehomedSite, type RescoredMembers, type RescoreScan } from "./rescore";
import { withdrawnSitesOf } from "./rescore-blank";
import { databaseRescore } from "./rescore-db";
import type { RescoreAnswer, RescoreOptions, RescoreQueue, RescoreRequest, RescoreStore, SiteWrite, StoredScanRow, StoredSiteRow } from "./rescore-port";
import { moves, onPageAtOf, rescoreRow, type Row } from "./rescore-row";
import { summaryOf } from "./rescore-summary";
import { behind, scanWriteOf } from "./rescore-write";

const OFFLINE_ADVICE = "The re-score reads stored data only and buys nothing (issues 1426, 1433).";

/** `body` with the network refused and the pass's own log lines (one per
 *  card counted) kept out of the job's one line. */
function quietly<T>(body: () => T): T {
  return offline("scan/rescore", OFFLINE_ADVICE, () => {
    const log = console.log;
    console.log = () => undefined;
    try {
      return body();
    } finally {
      console.log = log;
    }
  });
}

/** What the reading reads of `sites.market`: the concluded kind and place
 *  and the founder's place. */
function marketOfSite(market: Record<string, unknown> | null): NonNullable<RescoreScan["market"]> | null {
  if (market === null) return null;
  const current = (market.current ?? null) as { kind?: unknown; serves?: unknown } | null;
  const area = market.area as { place?: unknown } | undefined;
  // The rivals a tracked-prompt answer's lines are read against.
  const rivals = rivalsOf(market)?.map((rival) => ({ name: rival.name, domain: rival.domain }));
  return {
    ...(current?.kind === undefined ? {} : { kind: current.kind }),
    ...(current?.serves === undefined ? {} : { serves: current.serves }),
    ...(rivals === undefined ? {} : { rivals }),
    ...(area === undefined || area === null ? {} : { area }),
  };
}

function rivalsOf(market: Record<string, unknown> | null): readonly RivalConclusion[] | null {
  const current = market?.current as { rivals?: unknown } | undefined;
  return Array.isArray(current?.rivals) ? (current.rivals as RivalConclusion[]) : null;
}

function rehome(sites: readonly StoredSiteRow[], rows: readonly Row[]): { site: StoredSiteRow; moved: RehomedSite }[] {
  const out: { site: StoredSiteRow; moved: RehomedSite }[] = [];
  for (const site of sites) {
    const report = rows.find((row) => row.scan.siteId === site.id && row.scan.isCurrent)?.report ?? null;
    const moved = rehomeSite({
      id: site.id,
      domain: site.domain,
      competitors: site.competitors,
      rivals: rivalsOf(site.market),
      overridden: site.market?.rivalsOverridden === true,
      report: report === null ? null : { ...report, ownRankedRows: [] },
    });
    if (moved !== null) out.push({ site, moved });
  }
  return out;
}

/** A moved rival set as `sites` stores it, the first rivals kept under
 *  `market.rescored`. */
function siteWrite(site: StoredSiteRow, moved: RehomedSite, o: Pick<RescoreOptions, "version" | "at">): SiteWrite {
  const market = site.market ?? {};
  const current = (market.current ?? {}) as Record<string, unknown>;
  const rescored = market.rescored as { previous?: unknown } | undefined;
  return {
    id: site.id,
    market: {
      ...market,
      current: { ...current, rivals: moved.rivals },
      rescored: {
        previous: rescored?.previous ?? { rivals: current.rivals ?? null, competitors: site.competitors },
        at: o.at.toISOString(),
        by: o.version,
      },
    },
    competitors: moved.competitors,
    was: site.competitors,
  };
}

// ── The run ─────────────────────────────────────────────────────────────

/** Every stored scan, site rival set and stored name read again by the deployed code, nothing written. */
async function readAll(store: RescoreStore, at: Date, pagesToo = true) {
  const scans = await store.scans();
  const profiles = await store.profiles();
  const sites = await store.sites();
  // A paying site's market, read beside each of its scans' profiles.
  const markets = new Map(sites.map((site) => [site.id, marketOfSite(site.market)] as const));
  // The name an AI answer is read for, as the pass reads it: by the name rule, never the column as stored.
  const names = new Map(profiles.map((p) => [p.domain, promptSiteName(storedSiteName(p, p.home_title), p.domain)] as const));
  const renamed = profiles.flatMap((p) => {
    const name = rewrittenSiteName(p, p.home_title);
    return name === null ? [] : [{ domain: p.domain, ...name }];
  });
  const rows: Row[] = [];
  const unreadable: { id: string; because: string }[] = [];
  const byDomain = new Map<string, StoredScanRow[]>();
  for (const scan of scans) byDomain.set(scan.domain, [...(byDomain.get(scan.domain) ?? []), scan]);
  for (const [domain, ofDomain] of byDomain) {
    // A domain's home reads are held only while its own scans are scored.
    const reads = await store.homeReads(domain, ofDomain.flatMap((scan) => onPageAtOf(scan.report) ?? []));
    for (const scan of ofDomain) {
      const market = scan.siteId === null ? undefined : markets.get(scan.siteId);
      // A past scan's page answers are read once, and only where its site's rivals can read them; the check after an apply reads none.
      const pages = pagesToo && scan.siteId !== null && !scan.isCurrent && market?.rivals !== undefined ? pageAnswerKeys(scan, at) : null;
      const answers = scan.siteId !== null && scan.isCurrent ? await store.answers(scan.id) : pages === null ? [] : await store.answers(scan.id, pages);
      const measured = scan.siteId === null ? undefined : measuredOf(await store.ownReads(scan));
      const read = (scan.siteId !== null && scan.isCurrent) || pages !== null;
      const said = { siteName: names.get(domain) ?? null, answers, ...(read ? { answersRead: true as const } : {}), ...(market === undefined ? {} : { market }), ...(measured === undefined ? {} : { measured }) };
      const row = quietly(() => rescoreRow(scan, reads, said));
      if ("result" in row) rows.push(row);
      else unreadable.push(row);
    }
  }
  rows.sort((a, b) => a.scan.createdAt.localeCompare(b.scan.createdAt) || a.scan.id.localeCompare(b.scan.id));
  const scoreOf = (m: RescoredMembers) => (m.verdict.scoreAndBand.kind === "unmeasured" ? null : m.verdict.scoreAndBand.value.score);
  const rivalsIn = (m: RescoredMembers) => (m.rivals.kind === "unmeasured" ? null : m.rivals.value.length);
  const scoreMoves = rows
    .map(({ scan, result: { before, after } }) => ({ domain: scan.domain, before: scoreOf(before), after: scoreOf(after), rivalsBefore: rivalsIn(before), rivalsAfter: rivalsIn(after) }))
    .filter((m) => m.before !== m.after || m.rivalsBefore !== m.rivalsAfter);
  const ids = (pick: (row: Row) => boolean) => rows.filter(pick).map((row) => row.scan.id);
  // A scan that stands as stored though the code reads it differently stays stale once written.
  const [moving, standing] = [ids(moves), ids((row) => row.result.stale)];
  return { profiles, sites, renamed, rows, unreadable, scoreMoves, moving, standing, stale: [...new Set([...moving, ...standing])] };
}

/** Every stored scan and site rival set scored again; on apply, each one
 *  that moves written back unless the guard holds. */
export async function rescoreStored(store: RescoreStore, o: RescoreOptions): Promise<RescoreAnswer> {
  const { profiles, renamed, rows, unreadable, scoreMoves, moving, standing, ...read } = await readAll(store, o.at);
  // A withdrawn site's rivals are its market's, kept under `withdrawn`: it is not rehomed as well.
  const movesOf = (sites: readonly StoredSiteRow[]) => {
    const withdrawn = withdrawnSitesOf(sites, rows, { at: o.at, by: o.derivation ?? o.version });
    return { sites, withdrawn, movedSites: quietly(() => rehome(sites, rows)).filter(({ site }) => !withdrawn.some((w) => w.id === site.id)) };
  };
  let { sites, withdrawn, movedSites } = movesOf(read.sites);
  let held = o.guard === undefined ? null : heldBecause({ moves: scoreMoves, unreadable: unreadable.length, unreadableBefore: o.guard.unreadableBefore, afterApply: false, changed: 0 });
  let stale = read.stale;
  let written: { scans: number; left: string[]; names: number } | null = null;
  const unwritten: string[] = [];
  if (o.apply && held === null) {
    written = { scans: 0, left: [], names: 0 };
    for (const row of rows.filter((r) => moves(r) || behind(r))) {
      try {
        if (await store.writeScan(scanWriteOf(row, o.at.toISOString(), o.version))) written.scans += 1;
        else written.left.push(row.scan.id);
      } catch (error) {
        unwritten.push(`${row.scan.id} (${error instanceof Error ? error.message : String(error)})`);
      }
    }
    // Scoring every scan takes minutes: the sites are read again, so a market or competitor saved meanwhile stands.
    ({ sites, withdrawn, movedSites } = movesOf(await store.sites()));
    for (const w of [...movedSites.map(({ site, moved }) => siteWrite(site, moved, o)), ...withdrawn]) await store.writeSite(w);
    for (const name of renamed) if (await store.writeProfileName(name)) written.names += 1;
    stale = standing;
    if (written.left.length > 0) {
      // A scan written since it was read may now read as the code does, or not.
      const again = await readAll(store, o.at, false);
      held = heldBecause({ moves: again.scoreMoves, unreadable: again.unreadable.length, unreadableBefore: unreadable.length, afterApply: true, changed: again.moving.length });
      stale = again.stale;
    }
  }
  // Every run stores its stale list, which the report shows, so a dry run clears the stale reports too.
  invalidateReport([...rows.filter((row) => moves(row) || behind(row) || row.result.stale).map((row) => row.scan.domain), ...renamed.map((name) => name.domain)]);
  if (unwritten.length > 0) throw new Error(`${unwritten.length} stored ${unwritten.length === 1 ? "report was" : "reports were"} not written: ${unwritten.join("; ")}`);
  return {
    scansRead: rows.length + unreadable.length,
    scansChanged: moving.length,
    sitesMoved: movedSites.length + renamed.length + withdrawn.length,
    scansWritten: written?.scans ?? 0,
    scansLeft: written?.left.length ?? 0,
    scansUnreadable: unreadable.length,
    stale,
    scoreMoves,
    held,
    summary: `${held === null ? "" : `**Held:** ${held}. Nothing is asked after it.\n\n`}${quietly(() => summaryOf({ o, rows, unreadable, sites, movedSites, profiles, renamed, withdrawn, written, read: store.readBytes?.() }))}`,
  };
}

// ── The request ─────────────────────────────────────────────────────────

/** Answers one claimed request. A failure is written to its row, then rethrown for the job's own retry. */
export async function answerRequest(
  request: RescoreRequest,
  o: Omit<RescoreOptions, "apply">,
  db: RescoreQueue & RescoreStore = databaseRescore()
): Promise<Pick<RescoreAnswer, "scansRead" | "scansChanged" | "sitesMoved" | "scansWritten" | "scansLeft">> {
  try {
    const before = (await db.runs()).filter((r) => r.finishedAt !== null && r.error === null && r.unreadable !== null).at(-1);
    // A person's apply is how a held guard is moved on, so only the tick's is guarded.
    const guarded = request.mode === "dry" || request.auto === true;
    const options: RescoreOptions = { ...o, apply: request.mode === "apply", ...(guarded ? { guard: { unreadableBefore: before?.unreadable ?? null } } : {}) };
    const answer = await rescoreStored(db, options);
    await db.answer(request.id, answer, options);
    // The step's answer is stored between invocations: the counts, not the table.
    return { scansRead: answer.scansRead, scansChanged: answer.scansChanged, sitesMoved: answer.sitesMoved, scansWritten: answer.scansWritten, scansLeft: answer.scansLeft };
  } catch (error) {
    await db.failed(request.id, error instanceof Error ? error.message : String(error), o).catch(() => undefined);
    throw error;
  }
}

/** The request this tick answers: the oldest one waiting, or where none waits and production's derivation has no run, the guarded apply it asks itself.
 *  `held` where the guard or a failure stopped it: nothing is asked, and the tick says so. */
export async function claimRequest(
  at: Date,
  derivation: string | null,
  db: RescoreQueue = databaseRescore(),
  byItself: boolean = asksByItself()
): Promise<RescoreRequest | { held: string } | null> {
  const waiting = await db.claim(at);
  if (waiting !== null || derivation === null || !byItself) return waiting;
  const next = nextStep(await db.runs(), derivation);
  if ("held" in next) return next;
  if (!("ask" in next)) return null;
  await db.ask(next.ask, at);
  return db.claim(at);
}
