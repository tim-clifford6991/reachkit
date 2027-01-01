import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, psqlRows, resetSchema, applyMigrations } from "../db/substrate";

function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

let OWNER_ID = "";
let OTHER_ID = "";
let OWNED_SITE = "";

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

beforeAll(() => {
  resetSchema();
  applyMigrations();
  OWNER_ID = makeUser("owner-926@example.com");
  OTHER_ID = makeUser("other-926@example.com");
  OWNED_SITE = makeSite(OWNER_ID, "owned-926.example.com");
  makeSite(OTHER_ID, "other-926.example.com");
});

afterAll(() => {
  resetSchema();
});

describe("#926 — the corrections are keyed by site and live with it", () => {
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
    const doomed = makeSite(makeUser("doomed-926@example.com"), "doomed-926.example.com");
    psql(["-c", `insert into site_profile_edits (site_id) values ('${doomed}');`]);
    expect(raises(`delete from sites where id = '${doomed}';`)).toBe(true);

    // And the purge's own order works: the corrections, then the site.
    psql(["-c", `delete from site_profile_edits where site_id = '${doomed}';`]);
    expect(raises(`delete from sites where id = '${doomed}';`)).toBe(false);
  });
});
