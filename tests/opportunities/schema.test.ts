// The topic invariants the schema holds, each proved by Postgres refusing the row, on a live database.
// The substrate first: it reads this run's REST URL before `./env` sets a fixture one.
import { ANON_KEY, REST_URL, SERVICE_ROLE_KEY, loopbackFetch, psql, psqlRows, resetSchema, applyMigrations } from "../db/substrate";
import "./env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FAMILY_OF, type UnreadyReason } from "../../src/lib/opportunities/types";

/** Runs `sql` and returns whether it raised (never throws itself). */
function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

let SITE_ID = "";
let SCAN_ID = "";

beforeAll(() => {
  resetSchema();
  applyMigrations();
  const [user] = psqlRows(
    `insert into users (email, plan_status) values ('opps@example.com', 'active') returning id;`
  );
  const [site] = psqlRows(
    `insert into sites (user_id, domain) values ('${user?.[0]}', 'opps.example.com') returning id;`
  );
  const [scan] = psqlRows(
    `insert into scans (domain, tier, status) values ('opps.example.com', 'deep', 'done') returning id;`
  );
  SITE_ID = site?.[0] ?? "";
  SCAN_ID = scan?.[0] ?? "";
  if (!SITE_ID || !SCAN_ID) throw new Error("fixture rows returned no id");
});

afterAll(() => {
  resetSchema();
});

let rowCounter = 0;

type Row = {
  type?: string;
  family?: string;
  targetQuery?: string | null;
  targetRef?: string;
  proposedSlug?: string | null;
  fitBand?: string | null;
  effort?: string;
  evidence?: string | null;
  acceptance?: string | null;
  status?: string;
};

/** The `insert … returning id` for one opportunity, as SQL. Defaults form a
 *  valid Write row; each test varies the one field it is about. */
function insertSql(row: Row): string {
  rowCounter += 1;
  const {
    type = "answer_page",
    family = "write",
    targetQuery = `query ${rowCounter}`,
    targetRef = `ref-${rowCounter}`,
    proposedSlug = `slug-${rowCounter}`,
    fitBand = "winnable",
    effort = "0.50",
    evidence = `{"family":"${family}"}`,
    acceptance = `{"check":"row ${rowCounter}"}`,
    status = "open",
  } = row;
  const sqlText = (value: string | null) => (value === null ? "null" : `'${value.replace(/'/g, "''")}'`);
  return (
    `insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, ` +
    `fit_band, effort, evidence, acceptance, status) values (` +
    `'${SITE_ID}', '${SCAN_ID}', '${type}', '${family}', ${sqlText(targetQuery)}, '${targetRef}', ` +
    `${sqlText(proposedSlug)}, ${sqlText(fitBand)}, ${effort}, ` +
    `${evidence === null ? "null" : `'${evidence}'::jsonb`}, ` +
    `${acceptance === null ? "null" : `'${acceptance}'::jsonb`}, '${status}') returning id`
  );
}

/** Inserts a row and returns whether the database refused it. */
function refuses(row: Row): boolean {
  return raises(`${insertSql(row)};`);
}

/** Inserts a row that must succeed, returning its id. */
function insert(row: Row): string {
  const [out] = psqlRows(`${insertSql(row)};`);
  const id = out?.[0];
  if (!id) throw new Error("opportunity insert returned no id");
  return id;
}

/** A row of the given family, with the fields that family requires. */
function familyRow(type: string, extra: Row = {}): Row {
  const family = FAMILY_OF[type as keyof typeof FAMILY_OF];
  return {
    type,
    family,
    targetQuery: family === "fix" ? null : `query ${type}`,
    fitBand: family === "fix" ? null : "winnable",
    proposedSlug: family === "write" || family === "earn" ? `slug-${type}` : null,
    evidence: `{"family":"${family}"}`,
    ...extra,
  };
}

describe("§7 and SPEC §0: the nine kinds and the four families are closed in the schema", () => {
  it("every type in the enum is admitted, and an unknown type is refused", () => {
    for (const type of Object.keys(FAMILY_OF) as (keyof typeof FAMILY_OF)[]) {
      expect(refuses(familyRow(type)), `${type} was refused`).toBe(false);
    }
    expect(refuses(familyRow("answer_page", { type: "reword_page" }))).toBe(true);
  });

  it("the family column names exactly the three families", () => {
    expect(refuses({ family: "rewrite", evidence: '{"family":"rewrite"}' })).toBe(true);
  });

  it("the stored family is a constrained mirror of the type-to-family map", () => {
    // The map is the source of truth; the constraint is the mirror. A type
    // stored under any other family is refused, so the two cannot diverge.
    for (const type of Object.keys(FAMILY_OF) as (keyof typeof FAMILY_OF)[]) {
      const right = FAMILY_OF[type];
      for (const wrong of ["write", "improve", "fix"] as const) {
        if (wrong === right) continue;
        expect(
          refuses(familyRow(type, { family: wrong, evidence: `{"family":"${wrong}"}` })),
          `${type} stored as ${wrong} was admitted`
        ).toBe(true);
      }
    }
  });

  it("the evidence blob's discriminator must equal the row's family", () => {
    expect(refuses(familyRow("answer_page", { evidence: '{"family":"improve"}' }))).toBe(true);
    expect(refuses(familyRow("answer_page", { evidence: '{"family":"write"}' }))).toBe(false);
  });
});

describe("§7: `unblock` is instruction-shaped in the schema, not by convention", () => {
  it("a Fix row has no search and no band, and every other row has both", () => {
    expect(refuses(familyRow("unblock", { fitBand: "winnable" }))).toBe(true);
    expect(refuses(familyRow("unblock", { targetQuery: "some query" }))).toBe(true);
    expect(refuses(familyRow("expand_page", { fitBand: null }))).toBe(true);
    expect(refuses(familyRow("expand_page", { targetQuery: null }))).toBe(true);
  });

  it("the band column is closed to the three winnability handles", () => {
    for (const band of ["winnable", "reach", "not-yet"]) {
      expect(refuses(familyRow("answer_page", { fitBand: band })), band).toBe(false);
    }
    expect(refuses(familyRow("answer_page", { fitBand: "maybe" }))).toBe(true);
  });

  it("only a Write row proposes a slug", () => {
    expect(refuses(familyRow("expand_page", { proposedSlug: "slug-improve" }))).toBe(true);
    expect(refuses(familyRow("answer_page", { proposedSlug: null }))).toBe(true);
  });
});

describe("§7: the acceptance test is written once", () => {
  it("a before-update trigger refuses any change to it", () => {
    const id = insert(
      familyRow("answer_page", { targetRef: "acceptance-immutable", acceptance: '{"check":"written once"}' })
    );
    expect(raises(`update opportunities set acceptance = '{"check":"rewritten"}'::jsonb where id = '${id}';`)).toBe(
      true
    );
    // Everything else on the row still updates — the trigger guards the one
    // column and not the row.
    expect(raises(`update opportunities set status = 'queued' where id = '${id}';`)).toBe(false);
    expect(psqlRows(`select acceptance ->> 'check' from opportunities where id = '${id}';`)).toEqual([
      ["written once"],
    ]);
  });

  it("acceptance and evidence cannot be null", () => {
    expect(refuses(familyRow("answer_page", { evidence: null }))).toBe(true);
    expect(refuses(familyRow("answer_page", { acceptance: null }))).toBe(true);
  });
});

describe("de-duplication is the index's, and it survives a null search", () => {
  it("the partial unique index covers open and queued rows only", () => {
    const shape: Row = { targetRef: "dedupe-ref", targetQuery: "dedupe query" };
    expect(refuses(familyRow("answer_page", shape))).toBe(false);
    expect(refuses(familyRow("answer_page", shape))).toBe(true);
    // Closed rows are outside the predicate: the same target may be
    // recorded again once the open one is done or dismissed.
    expect(refuses(familyRow("answer_page", { ...shape, status: "done" }))).toBe(false);
    expect(refuses(familyRow("answer_page", { ...shape, status: "dismissed" }))).toBe(false);
  });

  it("a null target_query is coalesced, so two instructions cannot both be admitted", () => {
    // Nulls are distinct in a unique index; without the coalesce the Fix
    // family would de-duplicate against nothing.
    const shape: Row = { targetRef: "dedupe-fix-ref" };
    expect(refuses(familyRow("unblock", shape))).toBe(false);
    expect(refuses(familyRow("unblock", shape))).toBe(true);
  });

  it("effort is a number in the unit interval", () => {
    const [row] = psqlRows(
      `select data_type, numeric_precision, numeric_scale from information_schema.columns ` +
        `where table_schema = 'public' and table_name = 'opportunities' and column_name = 'effort';`
    );
    expect(row).toEqual(["numeric", "3", "2"]);
    expect(refuses(familyRow("answer_page", { effort: "1.01" }))).toBe(true);
    expect(refuses(familyRow("answer_page", { effort: "-0.01" }))).toBe(true);
    expect(refuses(familyRow("answer_page", { effort: "1.00" }))).toBe(false);
    expect(refuses(familyRow("answer_page", { effort: "0" }))).toBe(false);
  });
});

describe("supply is dated by one column and no counter", () => {
  it("`status_changed_at` and its trigger, and nothing else", () => {
    const [row] = psqlRows(
      `select data_type, is_nullable from information_schema.columns ` +
        `where table_schema = 'public' and table_name = 'opportunities' and column_name = 'status_changed_at';`
    );
    expect(row).toEqual(["timestamp with time zone", "NO"]);
    const columns = psqlRows(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'opportunities';`
    ).map(([name]) => name);
    expect(columns).not.toContain("supply_depth");
    expect(
      psqlRows(`select matviewname from pg_matviews where schemaname = 'public';`)
    ).toEqual([]);
  });

  it("the column moves only when the status does", () => {
    const id = insert(familyRow("answer_page", { targetRef: "status-clock" }));
    const before = psqlRows(`select status_changed_at from opportunities where id = '${id}';`);

    // An unconditional touch would move the date supply exhaustion is
    // dated from on any update at all.
    psql(["-v", "ON_ERROR_STOP=1", "-c", `update opportunities set volume = 42 where id = '${id}';`]);
    expect(psqlRows(`select status_changed_at from opportunities where id = '${id}';`)).toEqual(before);

    psql(["-v", "ON_ERROR_STOP=1", "-c", `update opportunities set status = 'queued' where id = '${id}';`]);
    expect(psqlRows(`select status_changed_at from opportunities where id = '${id}';`)).not.toEqual(before);
  });
});

/** A well-formed Write row plus whatever readiness columns the case sets.
 *  Written out rather than folded into `insertSql` so the default case
 *  inserts the columns the engine writes today and nothing else. */
function insertReadiness(columns: string, values: string): boolean {
  rowCounter += 1;
  return raises(
    `insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, ` +
      `proposed_slug, fit_band, effort, evidence, acceptance${columns}) values (` +
      `'${SITE_ID}', '${SCAN_ID}', 'answer_page', 'write', 'readiness ${rowCounter}', ` +
      `'readiness-ref-${rowCounter}', 'readiness-slug-${rowCounter}', 'winnable', 0.50, ` +
      `'{"family":"write"}'::jsonb, '{"check":"c"}'::jsonb${values});`
  );
}

describe("SPEC §6: a row carries its cluster, what it absorbed, and whether it is ready", () => {
  it("a row written by today's engine is unclustered, absorbs nothing and is not ready", () => {
    expect(insertReadiness("", "")).toBe(false);
    const [row] = psqlRows(
      `select cluster_key, absorbed_queries, ready, unready_reason from opportunities ` +
        `order by created_at desc limit 1;`
    );
    // `psql`'s tuple-only output renders a null as an empty field.
    expect(row).toEqual(["", "{}", "f", "not_assessed"]);
  });

  it("ready and its reason are a biconditional — never both, never neither", () => {
    expect(insertReadiness(", ready, unready_reason", ", true, null")).toBe(false);
    expect(insertReadiness(", ready, unready_reason", ", true, 'keyword_gate'")).toBe(true);
    expect(insertReadiness(", ready, unready_reason", ", false, null")).toBe(true);
  });

  it("the reason set is closed to §6's clauses", () => {
    for (const reason of ["not_assessed", "resting", "destination_cannot_address", "low_fit"] satisfies UnreadyReason[]) {
      expect(insertReadiness(", unready_reason", `, '${reason}'`), reason).toBe(false);
    }
    expect(insertReadiness(", unready_reason", ", 'we_felt_like_it'")).toBe(true);
  });

  it("a blank cluster key is not a cluster", () => {
    expect(insertReadiness(", cluster_key", ", '  '")).toBe(true);
    expect(insertReadiness(", cluster_key", ", 'user onboarding'")).toBe(false);
  });
});

describe("SPEC §6: at most one open row per cluster — the calendar's unit is one cluster-day", () => {
  it("a second open row in the same cluster is refused, and a closed one may take it again", () => {
    expect(insertReadiness(", cluster_key", ", 'pricing pages'")).toBe(false);
    expect(insertReadiness(", cluster_key", ", 'pricing pages'")).toBe(true);
    expect(insertReadiness(", cluster_key, status", ", 'pricing pages', 'done'")).toBe(false);
  });

  it("the Fix family is outside it: a barrier is not cluster work", () => {
    rowCounter += 1;
    const fixRow = (ref: string) =>
      raises(
        `insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, ` +
          `proposed_slug, fit_band, effort, evidence, acceptance, cluster_key) values (` +
          `'${SITE_ID}', '${SCAN_ID}', 'unblock', 'fix', null, '${ref}', null, null, 0.20, ` +
          `'{"family":"fix"}'::jsonb, '{"check":"c"}'::jsonb, 'robots');`
      );
    expect(fixRow("fix-cluster-a")).toBe(false);
    expect(fixRow("fix-cluster-b")).toBe(false);
  });

  it("two rows with no cluster yet never collide", () => {
    expect(insertReadiness("", "")).toBe(false);
    expect(insertReadiness("", "")).toBe(false);
  });
});

describe("SPEC §7 (issue 1559): a row's place in the committed week", () => {
  it("a day has a place and a date, a spare a place alone, and only a Q&A is a written-as type", () => {
    const id = insert(familyRow("answer_page", { targetRef: "week-plan" }));
    expect(raises(`update opportunities set plan_place = 0, planned_for = '2026-10-20' where id = '${id}';`)).toBe(false);
    expect(raises(`update opportunities set plan_place = 7, planned_for = null, plan_write_as = 'qa' where id = '${id}';`)).toBe(false);
    expect(raises(`update opportunities set plan_place = null, planned_for = '2026-10-20' where id = '${id}';`)).toBe(true);
    expect(raises(`update opportunities set plan_place = 1, plan_write_as = 'listicle' where id = '${id}';`)).toBe(true);
  });

  it("a committed row stores why it was placed; a row outside the week stores none", () => {
    const id = insert(familyRow("answer_page", { targetRef: "plan-reason" }));
    const why = `'{"points": 4, "parts": [{"part": "fit", "n": 3}, {"part": "demand", "n": 1}], "rule": "best"}'`;
    expect(raises(`update opportunities set plan_place = 0, planned_for = '2026-10-20', plan_reason = ${why} where id = '${id}';`)).toBe(false);
    expect(raises(`update opportunities set plan_reason = '"best"' where id = '${id}';`)).toBe(true);
    expect(raises(`update opportunities set plan_place = null, planned_for = null where id = '${id}';`)).toBe(true);
    expect(raises(`update opportunities set plan_place = null, planned_for = null, plan_reason = null where id = '${id}';`)).toBe(false);
  });
});

describe("SPEC §0: the Earn family publishes a page, so it proposes a slug", () => {
  it("a `listed_page` is admitted as `earn`, with a slug, and refused without one", () => {
    expect(refuses(familyRow("listed_page"))).toBe(false);
    expect(refuses(familyRow("listed_page", { proposedSlug: null }))).toBe(true);
    expect(refuses(familyRow("listed_page", { family: "write", evidence: '{"family":"write"}' }))).toBe(true);
  });
});

describe("a topic the customer stopped is told apart from one a gate dismissed", () => {
  let store: import("../../src/lib/opportunities/port").OpportunityStore;
  const stoppedOf = (id: string) => psqlRows(`select status, stopped from opportunities where id = '${id}';`)[0];

  beforeAll(async () => {
    process.env.SUPABASE_URL = REST_URL;
    process.env.SUPABASE_ANON_KEY = ANON_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;
    globalThis.fetch = loopbackFetch as unknown as typeof fetch;
    psql(["-c", "NOTIFY pgrst, 'reload schema';"]);
    await new Promise((resolve) => setTimeout(resolve, 500));
    store = (await import("../../src/lib/opportunities/store")).supabaseOpportunityStore();
  });

  it("a row is not stopped until a stop says so", () => {
    expect(stoppedOf(insert(familyRow("answer_page", { targetRef: "stop-default" })))).toEqual(["open", "f"]);
  });

  it("a gate's dismissal leaves it unstopped; a draft stop and a planned-page stop mark it", async () => {
    const gate = insert(familyRow("answer_page", { targetRef: "stop-gate", targetQuery: "gate dismissed search" }));
    const vetoed = insert(familyRow("answer_page", { targetRef: "stop-veto", targetQuery: "vetoed search" }));
    const planned = insert(familyRow("answer_page", { targetRef: "stop-planned", targetQuery: "planned search" }));
    psql(["-c", `update opportunities set absorbed_queries = '{"folded into vetoed"}' where id = '${vetoed}';`]);
    await store.markDismissed(gate);
    await store.markDismissed(vetoed, { stopped: true });
    expect(await store.stopUnwritten(planned)).toBe(true);
    expect([gate, vetoed, planned].map(stoppedOf)).toEqual([
      ["dismissed", "f"],
      ["dismissed", "t"],
      ["dismissed", "t"],
    ]);
    const searches = await store.dismissedSearches!(SITE_ID);
    expect(searches.filter((row) => /gate dismissed|vetoed|planned/.test(row.query)).map(({ query, stopped }) => [query, stopped]).sort()).toEqual([
      ["folded into vetoed", true],
      ["gate dismissed search", false],
      ["planned search", true],
      ["vetoed search", true],
    ]);
  });

  it("RLS still denies anon", () => {
    expect(psqlRows("select relrowsecurity from pg_class where relname = 'opportunities';")).toEqual([["t"]]);
    expect(psqlRows("select count(*) from pg_policies where tablename = 'opportunities' and 'anon' = any(roles);")).toEqual([["0"]]);
  });

  it("a hot topic's row is stored, its slug passing the write family's check", async () => {
    const { hotRow } = await import("../../src/lib/hot/offer");
    const angle = { search: "ai overviews website clicks", title: "What AI Overviews mean for your clicks", angle: null, fact: null, fit: 2 as const, changes: true, angles: [] };
    const reason = { signal: "news" as const, event: "AI Overviews", date: "2026-11-20", a: "a.com", b: "b.com", key: "news:k", detectedOn: "2026-11-24" };
    expect((await store.insert(hotRow({ siteId: SITE_ID, scanId: SCAN_ID, language: "en", angle, event: { claims: [] }, reason, now: new Date() }))).outcome).toBe("created");
  });

  it("an earlier pass's hot claim whose topic never landed is released, and one whose topic landed is kept", async () => {
    // `news:k` is the topic the case above stored.
    const claim = `'{"day":"2026-11-24","signal":"news","at":"2026-11-24T08:00:00.000Z"}'`;
    psql(["-v", "ON_ERROR_STOP=1", "-c", `insert into ops_events (kind, read, site_id, code) values ('hot_topic', ${claim}, '${SITE_ID}', 'news:k'), ('hot_topic', ${claim}, '${SITE_ID}', 'news:lost');`]);
    const held = await (await import("../../src/lib/hot/offer")).releaseUnlanded(SITE_ID, new Date("2026-11-30T08:00:00Z"));
    expect([[...held.keys()], psqlRows("select code from ops_events where kind = 'hot_topic';")]).toEqual([["news:k"], [["news:k"]]]);
  });
});
