// scripts/pass/weekly.ts — what follows a stored weekly report, run again through production's own `finishWeekly`: the
// topics and their top-up, the rivals' monthly re-check where due, and the health checks. `run.ts` loads the snapshot and hands over here.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { CAPS, PLAN_DEPTH, TOPIC_FIT } from "@/lib/config/constants";
import { HEALTH_CHECKS, parseHealth } from "@/lib/scan/health";
import type { ScanStatus } from "@/lib/scan/store";
import { finishWeekly } from "@/lib/scan/weekly";
import { cents } from "../lib/money.mjs";
import { psql } from "../local-run.mjs";
import { appendSpend } from "../spend-log.mjs";

type Bought = { source: string; cost_cents: number | string; billed_cents?: number | string | null; activity?: string; id?: string };
type Topic = { target_query: string; volume: number | null; business_fit: number | null; ready: boolean | null; unready_reason: string | null; fit_fact: unknown; status: string; family: string };

const writable = `o.status = 'open' and o.family in ('write', 'earn') and (o.business_fit is null or o.business_fit >= ${TOPIC_FIT.gate}) and not (o.ready = false and o.unready_reason in ('resting', 'out_of_reach'))`;

export async function replayWeekly(a: {
  live: boolean;
  root: string;
  site: string;
  siteId: string;
  scanId: string;
  weekStart: string;
  zone: string;
  status: ScanStatus;
  loadedAt: string;
  boughtFile: string;
  kept: readonly object[];
  say: (line: string) => void;
}): Promise<number> {
  const count = (): number => Number(psql(`select count(*) from public.opportunities o where o.site_id = '${a.siteId}' and ${writable};`).trim());
  const before = count();
  const checkedAt = (): string => psql(`select coalesce(market->>'rivalsCheckedAt', 'never') from public.sites where id = '${a.siteId}';`).trim();
  const checkedBefore = checkedAt();
  // `retaken`, so a week whose market went unanswered is derived as stored and never released.
  await finishWeekly({ siteId: a.siteId, domain: a.site, zone: a.zone, now: new Date() }, { scanId: a.scanId, weekStart: a.weekStart, zone: a.zone, retaken: true }, { status: a.status });
  const checkedAfter = checkedAt();
  const health = parseHealth(JSON.parse(psql(`select coalesce(health, 'null'::jsonb) from public.scans where id = '${a.scanId}';`).trim() || "null"));

  const supply = JSON.parse(psql(`select read from public.ops_events where kind = 'supply_pass' and code = '${a.scanId}' order by id desc limit 1;`).trim() || "{}") as { have?: number; topUp?: { fired: boolean; have: number; sources: Record<string, { offered: number; added: number }>; rejected: Record<string, number>; bought?: { seeds: string[]; cents: number; degraded?: string } } | null };
  const topUp = supply.topUp ?? null;
  const rows = JSON.parse(psql(`select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at), '[]'::jsonb) from public.fetches f where f.created_at >= '${a.loadedAt}';`).trim() || "[]") as Bought[];
  const topics = JSON.parse(psql(`select coalesce(jsonb_agg(jsonb_build_object('target_query', o.target_query, 'volume', o.volume, 'business_fit', o.business_fit, 'ready', o.ready, 'unready_reason', o.unready_reason, 'fit_fact', o.evidence->'fitFact', 'status', o.status, 'family', o.family) order by o.created_at), '[]'::jsonb) from public.opportunities o where o.site_id = '${a.siteId}' and o.created_at >= '${a.loadedAt}';`).trim() || "[]") as Topic[];
  const after = count();
  const topUpCents = rows.filter((row) => row.activity === "topup").reduce((sum, row) => sum + Number(row.cost_cents), 0);

  a.say(`\nWeekly derivation: ${before} writable before, ${after} after (PLAN_DEPTH ${PLAN_DEPTH})`);
  if (topUp === null) a.say("  top-up: not run");
  else {
    a.say(`  top-up: ${topUp.fired ? "fired" : "not fired"} at ${topUp.have}; ${Object.entries(topUp.sources).map(([n, s]) => `source ${n} offered ${s.offered}, added ${s.added}`).join("; ")}`);
    a.say(`  rejected: ${Object.entries(topUp.rejected).filter(([, n]) => n > 0).map(([why, n]) => `${why} ${n}`).join(", ") || "none"}`);
    if (topUp.bought !== undefined) a.say(`  bought: seeds ${topUp.bought.seeds.join(", ") || "none"}; ${cents(topUp.bought.cents)} of ${cents(CAPS.WEEK_C)}${topUp.bought.degraded === undefined ? "" : `; degraded ${topUp.bought.degraded}`}`);
  }
  a.say(`\nRivals: ${checkedAfter === checkedBefore ? `no re-check concluded, last checked ${checkedBefore}` : `re-checked ${checkedAfter}, before that ${checkedBefore}`}`);
  a.say("\nHealth");
  for (const check of health?.checks ?? []) a.say(`  ${check.pass ? "pass" : "FAIL"}  ${check.check} — ${check.detail}`);
  a.say("\nNew rows");
  for (const row of topics) a.say(`  ${row.target_query} — ${row.volume ?? "no volume"}/mo, fit ${row.business_fit ?? "unjudged"}, ${row.ready === false ? `held ${row.unready_reason}` : "ready"}; fitFact ${JSON.stringify(row.fit_fact ?? null)}`);
  a.say("\nLedger");
  for (const row of rows) a.say(`  ${row.activity ?? "?"}  ${row.source}  ${cents(Number(row.cost_cents))}`);

  const checks: [boolean, string][] = [
    [topUpCents <= CAPS.WEEK_C, `top-up ledger rows within WEEK_C: ${cents(topUpCents)}`],
    [topUp === null || topUp.fired === topUp.have < PLAN_DEPTH, "the top-up fires only under PLAN_DEPTH"],
    [topUpCents === 0 || topUp?.fired === true, "the top-up spends only on a short week"],
    [after >= 7 || topUp?.fired === true, `at least 7 writable, or the top-up tried: ${after}`],
    [health?.checks.length === HEALTH_CHECKS.length, `the pass recorded its health: ${health?.checks.length ?? 0} of ${HEALTH_CHECKS.length} checks`],
  ];
  a.say("\nAcceptance");
  for (const [ok, line] of checks) a.say(`  ${ok ? "✓" : "✗"} ${line}`);

  const paid = a.live ? rows.filter((row) => Number(row.cost_cents) > 0) : [];
  if (paid.length > 0) {
    for (const row of paid) appendSpend({ script: "pass", source: row.source, cents: Number(row.cost_cents), billed: row.billed_cents === null || row.billed_cents === undefined ? undefined : Number(row.billed_cents), domain: a.site });
    const kept = [...a.kept, ...paid.map((row) => ({ ...row, id: undefined, scan_id: `issue-box:${a.scanId.slice(0, 8)}` }))];
    writeFileSync(a.boughtFile, `${JSON.stringify(kept, null, 1)}\n`);
    a.say(`\nBought now: ${cents(paid.reduce((sum, row) => sum + Number(row.cost_cents), 0))} in ${paid.length} calls, kept in ${path.relative(a.root, a.boughtFile)} and written to the spend log.`);
  }
  return checks.every(([ok]) => ok) ? 0 : 1;
}
