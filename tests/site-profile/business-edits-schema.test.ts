// Issue #926 — `site_profile_edits`, against a live database.
//
// The migration's own claims, exercised rather than read: the table is keyed
// by site and carries no cascade (ADR-051 point 7, so the purge is what
// removes it), and the JSON columns refuse a shape no reader could use.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, psqlRows } from "../db/substrate";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");
const APPLIED = [
  "00000000000001_baseline.sql",
  "00000000000002_rls.sql",
  "20260912090000_sites_profile.sql",
  "20260921120000_sites_profile_edits.sql",
  "20261003130000_sites_profile_knowledge.sql",
];

function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

function resetSchema(): void {
  psql([
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;",
  ]);
}

let OWNER_ID = "";
let OTHER_ID = "";
let OWNED_SITE = "";
let OTHER_SITE = "";

function makeUser(email: string): string {
  const [row] = psqlRows(
    `insert into users (email, plan_status) values ('${email}', 'active') returning id;`
  );
  const id = row?.[0];
  if (!id) throw new Error(`user insert returned no id for ${email}`);
  return id;
}

function makeSite(userId: string, domain: string): string {
  const [row] = psqlRows(
    `insert into sites (user_id, domain) values ('${userId}', '${domain}') returning id;`
  );
  const id = row?.[0];
  if (!id) throw new Error(`site insert returned no id for ${domain}`);
  return id;
}

function columnOf(column: string): string[] {
  const [row] = psqlRows(
    `select data_type, is_nullable, coalesce(column_default, 'no default') from information_schema.columns ` +
      `where table_schema = 'public' and table_name = 'site_profile_edits' and column_name = '${column}';`
  );
  return row ?? [];
}

beforeAll(() => {
  resetSchema();
  for (const file of APPLIED) psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, file)]);
  OWNER_ID = makeUser("owner-926@example.com");
  OTHER_ID = makeUser("other-926@example.com");
  OWNED_SITE = makeSite(OWNER_ID, "owned-926.example.com");
  OTHER_SITE = makeSite(OTHER_ID, "other-926.example.com");
});

afterAll(() => {
  resetSchema();
});

describe("#926 — the corrections are keyed by site and live with it", () => {
  it("one row per site, and the key is the site", () => {
    expect(columnOf("site_id")).toEqual(["uuid", "NO", "no default"]);
    const [row] = psqlRows(
      `select c.contype from pg_constraint c join pg_class t on t.oid = c.conrelid ` +
        `where t.relname = 'site_profile_edits' and c.contype = 'p';`
    );
    expect(row?.[0]).toBe("p");
  });

  it("a second row for the same site is unrepresentable", () => {
    psql(["-c", `insert into site_profile_edits (site_id) values ('${OWNED_SITE}');`]);
    expect(raises(`insert into site_profile_edits (site_id) values ('${OWNED_SITE}');`)).toBe(true);
    psql(["-c", `delete from site_profile_edits where site_id = '${OWNED_SITE}';`]);
  });

  it("the key carries no cascade, so a site cannot be deleted around its corrections", () => {
    // ADR-051 point 7: "the purge is the only deleter, and a cascade is a
    // delete nobody asked for." The guarantee the missing cascade buys is
    // this one — a delete that would silently drop a customer's decisions
    // fails instead, and `src/lib/account/lifecycle/purge.ts` is what
    // clears the row first.
    const doomed = makeSite(OWNER_ID, "doomed-926.example.com");
    psql(["-c", `insert into site_profile_edits (site_id) values ('${doomed}');`]);
    expect(raises(`delete from sites where id = '${doomed}';`)).toBe(true);

    // And the purge's own order works: the corrections, then the site.
    psql(["-c", `delete from site_profile_edits where site_id = '${doomed}';`]);
    expect(raises(`delete from sites where id = '${doomed}';`)).toBe(false);
  });

  it("the purge names this table, before `sites`", () => {
    // The other half of the same claim, and the half a schema cannot state:
    // a table with no cascade that nothing purges is a row that outlives the
    // account. Read off the purge's own source, the way
    // `tests/account/lifecycle/schema.test.ts` reads the migrations — the
    // order is a literal in that file, and exporting it to be asserted
    // would widen a module's surface for a test's convenience.
    const purge = readFileSync(
      path.resolve(import.meta.dirname, "../../src/lib/account/lifecycle/purge.ts"),
      "utf8"
    );
    const mine = purge.indexOf('table: "site_profile_edits"');
    const sites = purge.indexOf('table: "sites"');
    expect(mine, "purge.ts does not name site_profile_edits").toBeGreaterThan(-1);
    expect(sites).toBeGreaterThan(-1);
    expect(mine).toBeLessThan(sites);
  });

  it("every decision column defaults to no decision, so a bare row means nothing was corrected", () => {
    expect(columnOf("removed")).toEqual(["jsonb", "NO", "'{}'::jsonb"]);
    expect(columnOf("added")).toEqual(["jsonb", "NO", "'{}'::jsonb"]);
    expect(columnOf("seen")).toEqual(["jsonb", "NO", "'{}'::jsonb"]);
    expect(columnOf("facts_off")).toEqual(["jsonb", "NO", "'[]'::jsonb"]);
    // The reworded sentence is the one that is absent until they write it.
    expect(columnOf("job")).toEqual(["text", "YES", "no default"]);
  });
});

describe("#926 — a shape no reader could use is refused", () => {
  it("the three field-keyed columns must be objects, not arrays", () => {
    // An array here reads back as "no decisions at all", which would
    // silently restore every item the customer removed.
    for (const column of ["removed", "added", "seen"]) {
      expect(
        raises(
          `insert into site_profile_edits (site_id, ${column}) values ('${OTHER_SITE}', '[]'::jsonb);`
        ),
        column
      ).toBe(true);
    }
  });

  it("the switched-off facts must be an array, not an object", () => {
    expect(
      raises(
        `insert into site_profile_edits (site_id, facts_off) values ('${OTHER_SITE}', '{}'::jsonb);`
      )
    ).toBe(true);
  });

  it("the switched-off list and the reworded sentence are bounded", () => {
    const tooMany = JSON.stringify(Array.from({ length: 501 }, (_, i) => `p${i}`));
    expect(
      raises(
        `insert into site_profile_edits (site_id, facts_off) values ('${OTHER_SITE}', '${tooMany}'::jsonb);`
      )
    ).toBe(true);
    const tooLong = "x".repeat(2001);
    expect(
      raises(
        `insert into site_profile_edits (site_id, job) values ('${OTHER_SITE}', '${tooLong}');`
      )
    ).toBe(true);
  });

  it("the founder's answers and a site's knowledge are objects, empty until written (issue 1133)", () => {
    expect(columnOf("answers")).toEqual(["jsonb", "NO", "'{}'::jsonb"]);
    expect(
      raises(`insert into site_profile_edits (site_id, answers) values ('${OTHER_SITE}', '[]'::jsonb);`)
    ).toBe(true);
    expect(raises(`insert into site_profiles (domain, knowledge) values ('k.example', '[]'::jsonb);`)).toBe(true);
    expect(raises(`insert into site_profiles (domain) values ('k.example');`)).toBe(false);
    expect(psqlRows(`select knowledge::text from site_profiles where domain = 'k.example';`)).toEqual([["{}"]]);
  });

  it("a well-formed row is taken", () => {
    expect(
      raises(
        `insert into site_profile_edits (site_id, removed, added, seen, facts_off, job) values ` +
          `('${OTHER_SITE}', '{"products":["a"]}'::jsonb, '{"claims":["b"]}'::jsonb, ` +
          `'{"products":["a","c"]}'::jsonb, '["a passage"]'::jsonb, 'We fix bikes');`
      )
    ).toBe(false);
    psql(["-c", `delete from site_profile_edits where site_id = '${OTHER_SITE}';`]);
  });
});
