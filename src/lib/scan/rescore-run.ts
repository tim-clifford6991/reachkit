// The production re-score: every stored scan and site rival set read from the database, scored again by the deployed code (`rescoreScan`, `rehomeSite`),
// and the before and after written back. Every scoring, rival or market change reaches every stored scan at 0¢: only stored rows are downloaded,
// and each computation runs inside `offline`, so no vendor, model or site is reachable; the database is the only network, outside it.
// It runs in steps: each scores as many domains as fit well inside a job step's time and lets their reports go, keeping what the guard and the summary read.
// Each stored read is scored from its facts (`fetch-facts.ts`), a cache outside these writes.
// A dry run, or an apply its guard holds, writes the summary only. An apply writes each moved scan through `rescore_scan`: only moved paths,
// the old report under `report.previous`, the stamps, and the checksum as guard, so a scan written since it was read is left alone and a second apply
// changes nothing. It raises on a change that did not land; the other scans are still written, and the run then ends with an error that counts the unwritten.
import type { StepRunner } from "@/jobs/types";
import { offline } from "@/lib/egress/offline";
import type { RivalConclusion } from "@/lib/market/infer/types";
import { promptSiteName } from "@/lib/market/prompts/names";
import { rewrittenSiteName, storedSiteName } from "@/lib/site-profile/site-name";
import { asksByItself, heldBecause, nextStep } from "./derivation";
import { measuredOf } from "./own-reads";
import { pageAnswerKeys } from "./page-rivals";
import { invalidateReport } from "./report-cache";
import { rehomeSite, type RehomedSite, type RescoreScan } from "./rescore";
import { adoptingScan, withdrawnSitesOf } from "./rescore-blank";
import { databaseRescore } from "./rescore-db";
import type { RescoreAnswer, RescoreOptions, RescoreQueue, RescoreRequest, RescoreStore, ScanRef, SiteWrite, StoredSiteRow } from "./rescore-port";
import { keptOf, moves, onPageAtOf, rescoreRow, type KeptRow, type Row } from "./rescore-row";
import { summaryOf, type SitesRead } from "./rescore-summary";
import { scanWriteOf } from "./rescore-write";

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

// A step stops opening domains here, so the one it is on ends well inside the platform's 300 s.
const STEP_MS = 100_000;
/** Times a report the database refused is written again before the run ends with an error. */
const WRITE_ROUNDS = 3;

interface Unreadable {
  id: string;
  because: string;
}

/** What every scan is scored beside: the sites' markets, and the name an AI answer is read for, by the name rule and never the column as stored. */
async function contextOf(store: RescoreStore) {
  const [sites, profiles] = [await store.sites(), await store.profiles()];
  return {
    sites,
    markets: new Map(sites.map((site) => [site.id, marketOfSite(site.market)] as const)),
    names: new Map(profiles.map((p) => [p.domain, promptSiteName(storedSiteName(p, p.home_title), p.domain)] as const)),
  };
}

/** One domain's scans read and scored again by the deployed code, nothing written. */
async function scoreDomain(store: RescoreStore, { markets, names }: Awaited<ReturnType<typeof contextOf>>, refs: readonly ScanRef[], at: Date) {
  const rows: Row[] = [];
  const unreadable: Unreadable[] = [];
  const scans = [];
  for (const ref of refs) scans.push(...[await store.report(ref)].filter((scan) => scan !== null));
  if (scans.length === 0) return { rows, unreadable };
  const domain = scans[0]!.domain;
  const reads = await store.homeReads(domain, scans.flatMap((scan) => onPageAtOf(scan.report) ?? []));
  for (const scan of scans) {
    const market = scan.siteId === null ? undefined : markets.get(scan.siteId);
    // A past scan's page answers are read once, and only where its site's rivals can read them.
    const pages = scan.siteId !== null && !scan.isCurrent && market?.rivals !== undefined ? pageAnswerKeys(scan, at) : null;
    const answers = scan.siteId !== null && scan.isCurrent ? await store.answers(scan.id) : pages === null ? [] : await store.answers(scan.id, pages);
    const measured = scan.siteId === null ? undefined : measuredOf(await store.ownReads(scan));
    const read = (scan.siteId !== null && scan.isCurrent) || pages !== null;
    const said = { siteName: names.get(domain) ?? null, answers, ...(read ? { answersRead: true as const } : {}), ...(market === undefined ? {} : { market }), ...(measured === undefined ? {} : { measured }) };
    const row = quietly(() => rescoreRow(scan, reads, said));
    if ("result" in row) rows.push(row);
    else unreadable.push(row);
  }
  return { rows, unreadable };
}

/** Every stored scan and site rival set scored again; on apply, each one
 *  that moves written back unless the guard holds. */
export async function rescoreStored(store: RescoreStore, o: RescoreOptions, run: StepRunner = (_name, body) => body()): Promise<RescoreAnswer> {
  const bytes = { read: 0, refresh: 0 };
  /** A step, and what it downloaded: a store counts within one step only. */
  const step: StepRunner = async (name, body) => {
    const done = await run(name, async () => {
      const was = store.readBytes?.();
      const did = await body();
      const now = store.readBytes?.();
      return { did, read: (now?.read ?? 0) - (was?.read ?? 0), refresh: (now?.refresh ?? 0) - (was?.refresh ?? 0) };
    });
    bytes.read += done.read;
    bytes.refresh += done.refresh;
    return done.did;
  };
  /** `items` in as many steps as their time takes: `each` one at a time, then what the step did settled together. */
  const inSteps = async <I, D, T>(name: string, items: readonly I[], each: (context: Awaited<ReturnType<typeof contextOf>>, item: I) => Promise<D>, settle: (did: readonly D[]) => Promise<T>): Promise<T[]> => {
    const out: T[] = [];
    for (let from = 0, n = 1; from < items.length; n++) {
      const part = await step(`${name}-${n}`, async () => {
        const until = Date.now() + STEP_MS;
        const context = await contextOf(store);
        const did: D[] = [];
        do did.push(await each(context, items[from + did.length]!));
        while (from + did.length < items.length && Date.now() < until);
        return { next: from + did.length, did: await settle(did) };
      });
      from = part.next;
      out.push(part.did);
    }
    return out;
  };
  const byDomain = async <T>(name: string, refs: readonly ScanRef[], each: (scored: Awaited<ReturnType<typeof scoreDomain>>) => T | Promise<T>): Promise<T[]> => {
    const domains = new Map<string, ScanRef[]>();
    for (const ref of refs) domains.set(ref.domain, [...(domains.get(ref.domain) ?? []), ref]);
    return (await inSteps(name, [...domains.values()], async (context, ofDomain) => each(await scoreDomain(store, context, ofDomain, o.at)), async (did) => did)).flat() as T[];
  };
  const score = async (name: string, refs: readonly ScanRef[]) => {
    const parts = await byDomain(name, refs, ({ rows, unreadable }) => ({ rows: rows.map(keptOf), unreadable }));
    const rows = parts.flatMap((part) => part.rows).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const scoreMoves = rows
      .map(({ domain, before, after }) => ({ domain, before: before.score, after: after.score, rivalsBefore: before.rivals?.length ?? null, rivalsAfter: after.rivals?.length ?? null }))
      .filter((m) => m.before !== m.after || m.rivalsBefore !== m.rivalsAfter);
    return { rows, scoreMoves, unreadable: parts.flatMap((part) => part.unreadable), moving: idsOf(rows, (row) => row.moves), standing: idsOf(rows, (row) => row.stale) };
  };

  const { refs, profiles, renamed, siteCount, marketed } = await step("list", async () => {
    const stored = await store.profiles();
    const names = stored.flatMap((p) => {
      const name = rewrittenSiteName(p, p.home_title);
      return name === null ? [] : [{ domain: p.domain, ...name }];
    });
    const all = await store.sites();
    return { siteCount: all.length, marketed: all.filter((site) => site.market !== null).map((site) => site.id), refs: (await store.scans()).map(({ id, domain, createdAt, siteId, isCurrent, freePageState = null }) => ({ id, domain, createdAt, siteId, isCurrent, freePageState })), profiles: stored.length, renamed: names };
  });
  const { rows, scoreMoves, unreadable, moving, standing } = await score("score", refs);
  let held = o.guard === undefined ? null : heldBecause({ moves: scoreMoves, unreadable: unreadable.length, unreadableBefore: o.guard.unreadableBefore, afterApply: false, changed: 0 });
  // A scan that stands as stored though the code reads it differently stays stale once written.
  let stale = [...new Set([...moving, ...standing])];
  const written = o.apply && held === null ? { scans: 0, left: [] as string[], names: 0 } : null;
  let unwritten: Unreadable[] = [];
  if (written !== null) {
    const judged = new Map(rows.filter((row) => row.moves).map((row) => [row.id, JSON.stringify(row)]));
    let todo = refs.filter((ref) => judged.has(ref.id));
    for (let round = 1; round <= WRITE_ROUNDS && todo.length > 0; round++) {
      const parts = await byDomain(`write-${round}`, todo, async (scored) => {
        const did = { scans: 0, left: scored.unreadable.map((row) => row.id), unwritten: [] as Unreadable[] };
        for (const row of scored.rows) {
          try {
            // One that no longer moves was written by this step before it was cut off; one that moves otherwise is not what the guard judged.
            // Its checksum is not compared: a refused write may already have dropped the raw rules.
            if (!moves(row)) did.scans += 1;
            else if (JSON.stringify(keptOf(row)) === judged.get(row.scan.id) && (await store.writeScan(scanWriteOf(row, o.at.toISOString(), o.version)))) did.scans += 1;
            else did.left.push(row.scan.id);
          } catch (error) {
            did.unwritten.push({ id: row.scan.id, because: error instanceof Error ? error.message : String(error) });
          }
        }
        return did;
      });
      written.scans += parts.reduce((sum, part) => sum + part.scans, 0);
      written.left.push(...parts.flatMap((part) => part.left));
      unwritten = parts.flatMap((part) => part.unwritten);
      todo = refs.filter((ref) => unwritten.some((row) => row.id === ref.id));
    }
  }
  const siteParts = await inSteps(
    "sites",
    marketed,
    async (context, id) => {
      const site = context.sites.find((each) => each.id === id);
      const needed = site === undefined ? [] : [rows.find((row) => row.siteId === id && row.isCurrent), adoptingScan(site, rows)];
      const scored: Row[] = [];
      for (const ref of new Set(needed)) if (ref !== undefined) scored.push(...(await scoreDomain(store, context, [ref], o.at)).rows);
      return { id, scored };
    },
    async (did) => {
      // The sites are read again here, after their scans, so a market or competitor saved meanwhile stands.
      const now = new Map((await store.sites()).map((site) => [site.id, site] as const));
      const part = { moved: [] as { domain: string; moved: RehomedSite["moved"] }[], withdrawn: [] as { domain: string; because: string }[] };
      for (const { id, scored } of did) {
        const site = now.get(id);
        if (site === undefined) continue;
        // A withdrawn site's rivals are its market's, kept under `withdrawn`: it is not rehomed as well.
        const withdrawn = withdrawnSitesOf([site], scored, { at: o.at, by: o.derivation ?? o.version });
        const moved = withdrawn.length > 0 ? [] : quietly(() => rehome([site], scored));
        if (written !== null) for (const w of [...moved.map((m) => siteWrite(site, m.moved, o)), ...withdrawn]) await store.writeSite(w);
        part.withdrawn.push(...withdrawn.map(({ domain, because }) => ({ domain, because })));
        part.moved.push(...moved.map((m) => ({ domain: site.domain, moved: m.moved.moved })));
      }
      return part;
    }
  );
  const sites: SitesRead = { read: siteCount, moved: siteParts.flatMap((part) => part.moved), withdrawn: siteParts.flatMap((part) => part.withdrawn) };
  if (written !== null) {
    if (renamed.length > 0) written.names = await step("names", async () => {
      let names = 0;
      for (const name of renamed) if (await store.writeProfileName(name)) names += 1;
      return names;
    });
    stale = standing;
    if (written.left.length > 0) {
      // A scan written since it was read may now read as the code does, or not.
      const left = new Set(written.left);
      const again = await score("check", refs.filter((ref) => left.has(ref.id)));
      held = heldBecause({ moves: again.scoreMoves, unreadable: unreadable.length + again.unreadable.length, unreadableBefore: unreadable.length, afterApply: true, changed: again.moving.length });
      stale = [...new Set([...again.moving, ...standing.filter((id) => !left.has(id)), ...again.standing])];
    }
  }
  // Every run stores its stale list, which the report shows, so a dry run clears the stale reports too.
  await step("cache", async () => invalidateReport([...rows.filter((row) => row.moves || row.stale).map((row) => row.domain), ...renamed.map((name) => name.domain)]));
  if (unwritten.length > 0) throw new Error(`${unwritten.length} stored ${unwritten.length === 1 ? "report was" : "reports were"} not written: ${unwritten.map((row) => `${row.id} (${row.because})`).join("; ")}`);
  return {
    scansRead: rows.length + unreadable.length,
    scansChanged: moving.length,
    sitesMoved: sites.moved.length + renamed.length + sites.withdrawn.length,
    scansWritten: written?.scans ?? 0,
    scansLeft: written?.left.length ?? 0,
    scansUnreadable: unreadable.length,
    stale,
    scoreMoves,
    held,
    summary: `${held === null ? "" : `**Held:** ${held}. Nothing is asked after it.\n\n`}${summaryOf({ o, rows, unreadable, sites, profiles, renamed, written, read: store.readBytes === undefined ? undefined : bytes })}`,
  };
}

const idsOf = (rows: readonly KeptRow[], pick: (row: KeptRow) => boolean): string[] => rows.filter(pick).map((row) => row.id);

// ── The request ─────────────────────────────────────────────────────────

/** Answers one claimed request, in steps. One that fails is closed where the platform gives its run up (`scanRescore.gaveUp`). */
export async function answerRequest(
  request: RescoreRequest,
  o: Omit<RescoreOptions, "apply">,
  db: RescoreQueue & RescoreStore = databaseRescore(),
  step: StepRunner = (_name, body) => body()
): Promise<void> {
  const unreadableBefore = await step("before", async () => (await db.runs()).filter((r) => r.finishedAt !== null && r.error === null && r.unreadable !== null).at(-1)?.unreadable ?? null);
  // A person's apply is how a held guard is moved on, so only the tick's is guarded.
  const guarded = request.mode === "dry" || request.auto === true;
  const options: RescoreOptions = { ...o, apply: request.mode === "apply", ...(guarded ? { guard: { unreadableBefore } } : {}) };
  const answer = await rescoreStored(db, options, step);
  await step("answer", () => db.answer(request.id, answer, options));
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
