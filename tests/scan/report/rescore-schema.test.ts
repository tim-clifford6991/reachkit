// `report_md5` and `rescore_scan`, against a live database: the guarded write a stored scan's new score is made with. It rewrites
// only the paths it is handed, keeps the report and columns it replaced, stamps who wrote it, and writes nothing where the
// report's checksum is no longer the one read.
//
// A `db`-project suite (`vitest.config.ts`'s `LIVE_SCHEMA_TESTS`), run
// against `scripts/db-substrate/` in CI's `schema · RLS` gate.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { stubEnv } from "../../jobs/env-fixture";
import { loopbackFetch, psql, psqlRows, REST_URL, SERVICE_ROLE_KEY, reloadRestSchema } from "../../db/substrate";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../supabase/migrations");
const APPLIED = [
  "00000000000001_baseline.sql",
  "00000000000002_rls.sql",
  "20260904110000_scans_current.sql",
  "20261014130000_scans_rescore.sql",
  "20261017140000_scans_rescore_auto.sql",
  "20261101130000_scans_rescore_reads.sql",
  "20261103180000_scans_rescore_reads_ids_first.sql",
  "20260903080000_fetches.sql",
  "20261101140000_fetches_facts.sql",
  "20261102120000_fetches_text.sql",
];
const FACTS = "20261101140000_fetches_facts.sql";

const fetchesColumns = () => psqlRows("select column_name, data_type, is_nullable, coalesce(column_default, '') from information_schema.columns where table_name = 'fetches' order by ordinal_position;");
let fetchesBefore: string[][] = [];

function run(sql: string): void {
  psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
}

function raises(sql: string): boolean {
  try {
    run(sql);
    return false;
  } catch {
    return true;
  }
}

function value(sql: string): string | undefined {
  return psqlRows(sql)[0]?.[0];
}

function resetSchema(): void {
  run("drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;");
}

const REPORT = {
  domain: "gusto.com",
  verdict: { scoreAndBand: { kind: "measured", value: { score: 0, band: "invisible" } } },
  aiAnswers: { rows: [{ cell: "cited", engines: [{ engine: "chatgpt", cell: "cited" }, { engine: "ai_overview", cell: "cited" }] }] },
  complete: true,
};

function scan(): string {
  const id = value(
    `insert into scans (domain, tier, status, score, drivers, report) values ('gusto.com', 'free', 'done', 0, '{"foundations":{"kind":"measured","value":0}}', '${JSON.stringify(REPORT)}'::jsonb) returning id;`
  );
  if (id === undefined) throw new Error("scan insert returned no id");
  return id;
}

function md5Of(id: string): string {
  return value(`select report_md5(s) from scans s where id = '${id}';`)!;
}

function rescore(id: string, md5: string, changes: unknown, by = "abc1234"): boolean {
  return (
    value(
      `select rescore_scan('${id}', '${md5}', '${JSON.stringify(changes)}'::jsonb, null, 'degraded', '{"foundations":{"kind":"unmeasured"}}'::jsonb, '2026-10-14T12:00:00.000Z', '${by}');`
    ) === "t"
  );
}

const CHANGES = [
  { path: ["verdict", "scoreAndBand"], value: { kind: "unmeasured", reason: "undeterminable" } },
  { path: ["complete"], value: false },
  { path: ["aiAnswers", "rows", "0", "engines", "1", "cell"], value: "absent" },
];

beforeAll(() => {
  resetSchema();
  for (const file of APPLIED) {
    if (file === FACTS) fetchesBefore = fetchesColumns();
    psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, file)]);
  }
});

afterAll(() => {
  resetSchema();
});

describe("rescore_scan — the one write of a stored scan's new score", () => {
  it("report_md5 is the stored report's checksum", () => {
    const id = scan();
    expect(md5Of(id)).toBe(value(`select md5(report::text) from scans where id = '${id}';`));
  });

  it("rewrites only the paths it is handed, keeps the report and columns it replaced, and stamps the commit", () => {
    const id = scan();
    expect(rescore(id, md5Of(id), CHANGES)).toBe(true);
    const report = JSON.parse(value(`select report from scans where id = '${id}';`)!) as Record<string, unknown>;
    expect(report.verdict).toEqual({ scoreAndBand: { kind: "unmeasured", reason: "undeterminable" } });
    expect(report.complete).toBe(false);
    expect(report.aiAnswers).toEqual({ rows: [{ cell: "cited", engines: [{ engine: "chatgpt", cell: "cited" }, { engine: "ai_overview", cell: "absent" }] }] });
    expect(report.domain).toBe("gusto.com");
    expect(report.previous).toEqual(REPORT);
    expect(report.previousColumns).toEqual({ score: 0, status: "done", drivers: { foundations: { kind: "measured", value: 0 } } });
    expect(report).toMatchObject({ rescoredAt: "2026-10-14T12:00:00.000Z", rescoredBy: "abc1234" });
    expect(psqlRows(`select score is null, status from scans where id = '${id}';`)[0]).toEqual(["t", "degraded"]);
  });

  it("writes nothing where the report changed after it was read", () => {
    const id = scan();
    const read = md5Of(id);
    run(`update scans set report = report || '{"complete": false}'::jsonb where id = '${id}';`);
    const between = value(`select report::text from scans where id = '${id}';`);
    expect(rescore(id, read, CHANGES)).toBe(false);
    expect(value(`select report::text from scans where id = '${id}';`)).toBe(between);
    expect(value(`select score from scans where id = '${id}';`)).toBe("0");
  });

  it("a second re-score keeps the first originals, not the report the first one wrote", () => {
    const id = scan();
    expect(rescore(id, md5Of(id), CHANGES, "first")).toBe(true);
    expect(rescore(id, md5Of(id), [{ path: ["complete"], value: true }], "second")).toBe(true);
    const report = JSON.parse(value(`select report from scans where id = '${id}';`)!) as Record<string, unknown>;
    expect(report.previous).toEqual(REPORT);
    expect(report.previousColumns).toMatchObject({ score: 0, status: "done" });
    expect(report.rescoredBy).toBe("second");
    expect((report.previous as Record<string, unknown>).previous).toBeUndefined();
  });
});

describe("rescore_scan — a true means every change landed", () => {
  function call(id: string, md5: string, changes: unknown): string {
    return `select rescore_scan('${id}', '${md5}', '${JSON.stringify(changes)}'::jsonb, null, 'degraded', null, '2026-11-01T12:00:00.000Z', 'abc1234');`;
  }

  it("raises and writes nothing where a change's parent is missing or its index is past the array", () => {
    for (const lost of [
      { path: ["missing", "child"], value: 1 },
      { path: ["aiAnswers", "rows", "5"], value: { cell: "absent" } },
    ]) {
      const id = scan();
      const before = value(`select report::text || score from scans where id = '${id}';`);
      expect(raises(call(id, md5Of(id), [CHANGES[1], lost]))).toBe(true);
      expect(value(`select report::text || score from scans where id = '${id}';`)).toBe(before);
    }
  });

  it("a new key under a parent that exists lands, and a stale checksum still writes nothing", () => {
    const id = scan();
    const read = md5Of(id);
    expect(rescore(id, read, [{ path: ["verdict", "fresh"], value: true }])).toBe(true);
    expect(value(`select report->'verdict'->>'fresh' from scans where id = '${id}';`)).toBe("true");
    expect(rescore(id, read, [{ path: ["complete"], value: false }])).toBe(false);
    expect(value(`select report->>'complete' from scans where id = '${id}';`)).toBe("true");
  });
});

it("no customer's session writes a score or reads what a re-score left", () => {
  for (const [role, can] of [["anon", "f"], ["authenticated", "f"], ["service_role", "t"]]) {
    expect(value(`select has_function_privilege('${role}', 'rescore_scan(uuid, text, jsonb, integer, text, jsonb, text, text)', 'execute');`)).toBe(can);
  }
  // Written no more, and still no customer's to read.
  for (const role of ["anon", "authenticated"]) {
    expect(value(`select has_function_privilege('${role}', 'rescore_reports(timestamptz, uuid, integer)', 'execute') or has_table_privilege('${role}', 'rescore_runs', 'select');`)).toBe("f");
  }
});

describe("fetch_facts — the re-score's facts of each stored read", () => {
  it("adds no column to fetches and changes none", () => expect([fetchesBefore.length > 0, fetchesColumns()]).toEqual([true, fetchesBefore]));

  it("keeps one row per read, overwritten at a new version, deleted by its scan before its read, and reached by the service role alone", () => {
    const scanId = scan();
    const id = value(`insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload) values ('${scanId}', 'egress.safeFetch', 'https://gusto.com/', 1, 0, 0, '{}'::jsonb) returning id;`)!;
    const put = (version: string) => run(`insert into fetch_facts (fetch_id, scan_id, facts_version, facts) values ('${id}', '${scanId}', '${version}', '{"v":"${version}"}'::jsonb) on conflict (fetch_id) do update set facts_version = excluded.facts_version, facts = excluded.facts;`);
    ["v1", "v2"].forEach(put);
    expect(psqlRows(`select facts_version, facts->>'v' from fetch_facts where fetch_id = '${id}';`)).toEqual([["v2", "v2"]]);
    expect(raises(`insert into fetch_facts (fetch_id, scan_id, facts_version, facts) values (gen_random_uuid(), '${scanId}', 'v1', '{}'::jsonb);`)).toBe(true);
    expect(raises(`delete from fetches where id = '${id}';`)).toBe(true);
    run(`delete from fetch_facts where scan_id = '${scanId}'; delete from fetches where scan_id = '${scanId}';`);
    expect(psqlRows("select relrowsecurity, (select count(*) from pg_policies where tablename = 'fetch_facts') from pg_class where relname = 'fetch_facts';")).toEqual([["t", "0"]]);
    for (const [role, can] of [["anon", "f"], ["authenticated", "f"], ["service_role", "t"]]) {
      for (const privilege of ["select", "insert", "update", "delete"]) expect(value(`select has_table_privilege('${role}', 'fetch_facts', '${privilege}');`)).toBe(can);
    }
  });
});

describe("fetch_text — the grounding's text of each stored read", () => {
  it("adds no column to fetches and changes none", () => expect(fetchesColumns()).toEqual(fetchesBefore));

  it("keeps one row per read with its timestamp as written, deleted by its scan before its read, and reached by the service role alone", () => {
    const scanId = scan();
    const id = value(`insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload) values ('${scanId}', 'egress.safeFetch', 'https://gusto.com/', 1, 0, 0, '{}'::jsonb) returning id;`)!;
    const put = (version: string) => run(`insert into fetch_text (fetch_id, scan_id, text_version, url, read_at, rendered, document, text, examples, questions) values ('${id}', '${scanId}', '${version}', 'https://gusto.com/', '2026-11-02T09:00:00.123Z', false, true, 'Payroll ${version}', '[]'::jsonb, '[]'::jsonb) on conflict (fetch_id) do update set text_version = excluded.text_version, text = excluded.text;`);
    ["t1", "t2"].forEach(put);
    expect(psqlRows(`select text_version, text, read_at from fetch_text where fetch_id = '${id}';`)).toEqual([["t2", "Payroll t2", "2026-11-02T09:00:00.123Z"]]);
    expect(raises(`insert into fetch_text (fetch_id, scan_id, text_version, url, read_at, rendered, document, text, examples, questions) values (gen_random_uuid(), '${scanId}', 't1', 'u', 'r', false, false, '', '[]'::jsonb, '[]'::jsonb);`)).toBe(true);
    expect(raises(`delete from fetches where id = '${id}';`)).toBe(true);
    run(`delete from fetch_text where scan_id = '${scanId}'; delete from fetches where scan_id = '${scanId}';`);
    expect(value(`select count(*) from fetches where scan_id = '${scanId}';`)).toBe("0");
    expect(value("select count(*) from pg_indexes where tablename = 'fetch_text' and indexdef like '%(scan_id)%';")).toBe("1");
    expect(psqlRows("select relrowsecurity, (select count(*) from pg_policies where tablename = 'fetch_text') from pg_class where relname = 'fetch_text';")).toEqual([["t", "0"]]);
    for (const [role, can] of [["anon", "f"], ["authenticated", "f"], ["service_role", "t"]]) {
      for (const privilege of ["select", "insert", "update", "delete"]) expect(value(`select has_table_privilege('${role}', 'fetch_text', '${privilege}');`)).toBe(can);
    }
  });
});

describe("prunePageHtml — one payload at a time, derived rows kept before its html goes", () => {
  it("derives only the missing rows, keeps an older row, stamps a read without html as it was, and a read whose derive throws keeps its html", async () => {
    for (const file of ["20261103150000_jobs_ops_events.sql", "20261121100000_fetches_html_pruned_at.sql", "20261121100100_fetches_html_due_index.sql"]) psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, file)]);
    run("truncate fetch_facts, fetch_text, fetches;");
    const scanId = scan();
    const page = `{"url":"https://gusto.com/","status":200,"html":"<html><head><title>Gusto</title></head><body><main><h1>Payroll</h1><p>Run payroll for your whole team in minutes.</p></main></body></html>","bytes":140,"readAt":"2026-10-01T00:00:00Z","headers":{"content-type":"text/html"}}`;
    const read = (days: number, payload = page) => value(`insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload, created_at) values ('${scanId}', 'egress.safeFetch', 'https://gusto.com/', 1, 3, 3, '${payload}'::jsonb, now() - interval '${days} days') returning id;`)!;
    const [old, older, bare, young] = [read(34), read(33), read(32, `{"url":"https://gusto.com/","status":404}`), read(29)];
    run(`insert into fetch_facts (fetch_id, scan_id, facts_version, facts) values ('${older}', '${scanId}', 'v0', '{"kept":true}'::jsonb);`);
    const payload = (id: string) => value(`select payload::text from fetches where id = '${id}';`)!;
    const bareBefore = payload(bare);
    reloadRestSchema();
    const [{ pageFactsOf }, { textRowOf }] = await Promise.all([import("@/lib/scan/page-facts"), import("@/lib/measure/text-store")]);
    const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
    const tick = async () => {
      stubEnv(false);
      for (const [key, to] of [["SUPABASE_URL", REST_URL], ["SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY], ["VERCEL_ENV", "production"], ["RK_FACTS_VERSION", "f1"], ["RK_TEXT_VERSION", "t1"]]) vi.stubEnv(key!, to!);
      const realFetch = globalThis.fetch;
      globalThis.fetch = loopbackFetch as unknown as typeof fetch;
      try {
        await (await import("@/lib/costs/ledger")).prunePageHtml();
      } finally {
        globalThis.fetch = realFetch;
        vi.unstubAllEnvs();
      }
    };
    const state = (id: string) => psqlRows(`select payload ? 'html', html_pruned_at is not null, (select facts_version || ':' || facts::text from fetch_facts where fetch_id = f.id), (select json_build_object('v', text_version, 'url', url, 'read_at', read_at, 'rendered', rendered, 'document', document, 'text', text, 'examples', examples, 'questions', questions)::text from fetch_text where fetch_id = f.id) from fetches f where id = '${id}';`)[0]!;
    const facts = (cell: string) => [cell.slice(0, cell.indexOf(":")), JSON.parse(cell.slice(cell.indexOf(":") + 1)) as unknown];
    const text = (cell: string) => JSON.parse(cell) as unknown;
    await tick();
    expect([state(old).slice(0, 2), facts(state(old)[2]!), text(state(old)[3]!)]).toEqual([["f", "t"], ["f1", json(pageFactsOf("https://gusto.com/", JSON.parse(page)))], { v: "t1", ...textRowOf("egress.safeFetch", JSON.parse(page)) }]);
    expect([state(older).slice(0, 2), facts(state(older)[2]!)]).toEqual([["f", "t"], ["v0", { kept: true }]]);
    expect([state(bare)[1], payload(bare)]).toEqual(["t", bareBefore]);
    expect(state(young)).toEqual(["t", "f", "", ""]);
    const refused = read(31);
    run(`create function public.refuse_facts() returns trigger language plpgsql as $$ begin if new.fetch_id = '${refused}' then raise exception 'refused'; end if; return new; end $$; create trigger refuse_facts before insert on public.fetch_facts for each row execute function public.refuse_facts();`);
    try {
      await tick();
    } finally {
      run("drop trigger refuse_facts on public.fetch_facts; drop function public.refuse_facts();");
    }
    expect([state(refused), value("select count(*) from ops_events where kind = 'page_html_prune';")]).toEqual([["t", "f", "", ""], "1"]);
  });
});
