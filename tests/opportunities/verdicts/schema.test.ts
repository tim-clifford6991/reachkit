// The invariants `page_verdicts` holds, each proved by Postgres refusing the row, on a live database.
import "../env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NotJudgeableCause } from "../../../src/lib/opportunities/verdicts/types";
import { psql, psqlRows, resetSchema, applyMigrations } from "../../db/substrate";

/** One tuple-only row per line, `|`-separated columns — easy to split. */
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
let PUBLICATION_ID = "";
let SECOND_PUBLICATION_ID = "";

function makePublication(slug: string): string {
  const [scan] = psqlRows(
    `insert into scans (site_id, domain, tier, status) values ('${SITE_ID}', 'verdicts.example.com', 'weekly', 'done') returning id;`
  );
  const [opportunity] = psqlRows(
    `insert into opportunities (site_id, scan_id, type, family, target_query, proposed_slug, title, target_ref, fit_band, effort, evidence, acceptance) values (` +
      `'${SITE_ID}', '${scan?.[0]}', 'answer_page', 'write', 'q ${slug}', '${slug}', 'T ${slug}', 'ref', 'winnable', 0.5, '{"family":"write"}', '{"check":"c"}') returning id;`
  );
  const [draft] = psqlRows(
    `insert into drafts (opportunity_id, site_id, state, title) values ('${opportunity?.[0]}', '${SITE_ID}', 'published', 'T ${slug}') returning id;`
  );
  const [publication] = psqlRows(
    `insert into publications (draft_id, site_id, destination) values ('${draft?.[0]}', '${SITE_ID}', 'hosted') returning id;`
  );
  return publication?.[0] ?? "";
}

beforeAll(() => {
  resetSchema();
  applyMigrations();
  const [user] = psqlRows(
    `insert into users (email, plan_status) values ('verdicts@example.com', 'active') returning id;`
  );
  const [site] = psqlRows(
    `insert into sites (user_id, domain) values ('${user?.[0]}', 'verdicts.example.com') returning id;`
  );
  SITE_ID = site?.[0] ?? "";
  PUBLICATION_ID = makePublication("first");
  SECOND_PUBLICATION_ID = makePublication("second");
  if (!PUBLICATION_ID || !SECOND_PUBLICATION_ID) throw new Error("fixture rows returned no id");
});

afterAll(() => {
  resetSchema();
});

/** A verdict row, and whether the database refused it. */
function refuses(opts: {
  publicationId?: string;
  weekStart?: string;
  verdict?: string;
  cause?: string | null;
}): boolean {
  const { publicationId = PUBLICATION_ID, weekStart = "2026-09-07", verdict = "working", cause = null } = opts;
  return raises(
    `insert into page_verdicts (publication_id, site_id, week_start, verdict, cause) values (` +
      `'${publicationId}', '${SITE_ID}', '${weekStart}', '${verdict}', ${cause === null ? "null" : `'${cause}'`});`
  );
}

describe("REQ-063 c1: one verdict per page per week", () => {
  it("the unique key is (publication_id, week_start), which is what makes a re-run idempotent", () => {
    expect(refuses({ weekStart: "2026-09-07" })).toBe(false);
    expect(refuses({ weekStart: "2026-09-07", verdict: "too_early" })).toBe(true);
    // The next week, and another page's same week, are both free.
    expect(refuses({ weekStart: "2026-09-14" })).toBe(false);
    expect(refuses({ publicationId: SECOND_PUBLICATION_ID, weekStart: "2026-09-07" })).toBe(false);
  });

  it("week_start is a date — the site-local Monday, never an instant", () => {
    const [row] = psqlRows(
      `select data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'page_verdicts' and column_name = 'week_start';`
    );
    expect(row).toEqual(["date", "NO"]);
  });
});

describe("REQ-063 c6: the cause is written exactly when the verdict is not_judgeable", () => {
  it("the four verdict values are closed in the schema", () => {
    for (const verdict of ["working", "too_early", "not_working"]) {
      expect(refuses({ weekStart: `2026-10-0${["working", "too_early", "not_working"].indexOf(verdict) + 1}`, verdict })).toBe(false);
    }
    expect(refuses({ weekStart: "2026-10-05", verdict: "not_judgeable", cause: "unpublished" })).toBe(false);
    expect(refuses({ weekStart: "2026-10-06", verdict: "inconclusive" })).toBe(true);
  });

  it("all five causes are closed in the schema, and no sixth is admitted", () => {
    let week = 10;
    for (const cause of ["search_untracked", "unpublished", "page_not_found", "question_left_set", "domain_changed"] satisfies NotJudgeableCause[]) {
      week += 1;
      expect(refuses({ weekStart: `2026-11-${week}`, verdict: "not_judgeable", cause }), cause).toBe(false);
    }
    // The one value that must never appear: `could_not_confirm` is a
    // `VerifyNote` and never a cause (ADR-085 decision 4). A schema that
    // admitted it would make the merge storable.
    expect(refuses({ weekStart: "2026-11-30", verdict: "not_judgeable", cause: "could_not_confirm" })).toBe(true);
  });

  it("the biconditional holds in both directions, so neither a causeless retirement nor a caused verdict is representable", () => {
    expect(refuses({ weekStart: "2026-12-01", verdict: "not_judgeable", cause: null })).toBe(true);
    expect(refuses({ weekStart: "2026-12-02", verdict: "working", cause: "unpublished" })).toBe(true);
  });
});

describe("ADR-071 point 2: two of the four standings have no row shape at all", () => {
  it("neither not_measured nor no_week is storable — their absence is their representation", () => {
    expect(refuses({ weekStart: "2026-12-03", verdict: "not_measured" })).toBe(true);
    expect(refuses({ weekStart: "2026-12-04", verdict: "not_judgeable", cause: "no_week" })).toBe(true);
  });
});

describe("ADR-072 decision 5c: insert-only is a permission, not a convention", () => {
  it("select and insert are granted; update and delete are granted to nobody", () => {
    const grants = psqlRows(
      `select grantee, privilege_type from information_schema.role_table_grants ` +
        `where table_schema = 'public' and table_name = 'page_verdicts' ` +
        `and grantee in ('anon', 'authenticated', 'service_role') order by grantee, privilege_type;`
    );
    expect(grants).toEqual([
      ["service_role", "INSERT"],
      ["service_role", "SELECT"],
    ]);
  });

  it("there is no is_judgeable column, and nothing a writer could clear", () => {
    const columns = psqlRows(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'page_verdicts';`
    ).map(([name]) => name);
    expect(columns.filter((name) => /is_?judgeable/i.test(name ?? ""))).toEqual([]);
  });
});

describe("BP-051 decision 1: there is no column anywhere holding one latest verdict per publication", () => {
  it("`publications` carries no verdict column", () => {
    const columns = psqlRows(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'publications';`
    ).map(([name]) => name);
    expect(columns).not.toContain("verdict");
  });
});

describe("each index is a read", () => {
  it("one page's weeks, and one site's week", () => {
    const indexes = psqlRows(
      `select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'page_verdicts' order by indexname;`
    );
    expect(indexes.map(([name]) => name)).toEqual([
      "page_verdicts_one_per_page_per_week",
      "page_verdicts_pkey",
      "page_verdicts_site_week_idx",
    ]);
    expect(indexes.find(([name]) => name === "page_verdicts_site_week_idx")?.[1]).toMatch(
      /ON public\.page_verdicts USING btree \(site_id, week_start\)/
    );
  });
});
