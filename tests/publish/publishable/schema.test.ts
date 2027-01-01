// The columns the veto writes and the settings save it depends on, against the whole schema on a live database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REST_URL, SERVICE_ROLE_KEY, applyMigrations, loopbackFetch, psql, psqlRows, reloadRestSchema, resetSchema } from "../../db/substrate";
import { applyEnvFixture } from "../../mail/env-fixture";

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
let OTHER_SITE_ID = "";
let OPPORTUNITY_ID = "";
let OTHER_OPPORTUNITY_ID = "";

function makeSite(email: string, domain: string): { siteId: string; opportunityId: string } {
  const [user] = psqlRows(`insert into users (email, plan_status) values ('${email}', 'active') returning id;`);
  const [site] = psqlRows(
    `insert into sites (user_id, domain) values ('${user?.[0]}', '${domain}') returning id;`
  );
  const [scan] = psqlRows(
    `insert into scans (site_id, domain, tier, status) values ('${site?.[0]}', '${domain}', 'deep', 'done') returning id;`
  );
  const [opportunity] = psqlRows(
    `insert into opportunities (site_id, scan_id, type, family, target_query, proposed_slug, title, target_ref, fit_band, effort, evidence, acceptance) values (` +
      `'${site?.[0]}', '${scan?.[0]}', 'answer_page', 'write', 'a query', 'a-slug', 'A title', 'ref', 'winnable', 0.5, '{"family":"write"}', '{"check":"c"}') returning id;`
  );
  return { siteId: site?.[0] ?? "", opportunityId: opportunity?.[0] ?? "" };
}

beforeAll(() => {
  resetSchema();
  // Supabase's own default, so the service client reaches every table as it does in production.
  psql(["-c", "alter default privileges in schema public grant all on tables to service_role;"]);
  applyMigrations();
  const mine = makeSite("veto@example.com", "veto.example.com");
  const theirs = makeSite("other@example.com", "other.example.com");
  SITE_ID = mine.siteId;
  OPPORTUNITY_ID = mine.opportunityId;
  OTHER_SITE_ID = theirs.siteId;
  OTHER_OPPORTUNITY_ID = theirs.opportunityId;
  if (!SITE_ID || !OTHER_SITE_ID) throw new Error("fixture rows returned no id");
});

afterAll(() => {
  resetSchema();
});

/** A draft on the fixture site, in `in_review` unless told otherwise. */
function insertDraft(opts: { state?: string; other?: boolean; columns?: Record<string, string> } = {}): string {
  const { state = "in_review", other = false, columns = {} } = opts;
  const names = ["opportunity_id", "site_id", "state", "title", ...Object.keys(columns)];
  const values = [
    `'${other ? OTHER_OPPORTUNITY_ID : OPPORTUNITY_ID}'`,
    `'${other ? OTHER_SITE_ID : SITE_ID}'`,
    `'${state}'`,
    "'A page'",
    ...Object.values(columns),
  ];
  const [row] = psqlRows(
    `insert into drafts (${names.join(", ")}) values (${values.join(", ")}) returning id;`
  );
  const id = row?.[0];
  if (!id) throw new Error("draft insert returned no id");
  return id;
}

function columnOf(table: string, column: string): string[] {
  const [row] = psqlRows(
    `select data_type, is_nullable from information_schema.columns ` +
      `where table_schema = 'public' and table_name = '${table}' and column_name = '${column}';`
  );
  return row ?? [];
}

/** Does the named function's body contain `fragment`? Asked as a boolean:
 *  `prosrc` spans lines and carries `|`, which `psqlRows` splits on. */
function bodyContains(fn: string, fragment: string): boolean {
  const [row] = psqlRows(
    `select bool_or(p.prosrc like '%${fragment}%') from pg_proc p ` +
      `join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '${fn}';`
  );
  return row?.[0] === "t";
}

describe("the telling and the token are columns on `drafts`", () => {
  it.each([
    ["told", "jsonb"],
    ["veto_token_hash", "text"],
    ["veto_token_expires_at", "timestamp with time zone"],
  ])("adds `%s`, nullable", (column, type) => {
    expect(columnOf("drafts", column)).toEqual([type, "YES"]);
  });

  it("the token column holds a hash, and no column holds the token itself", () => {
    expect(columnOf("drafts", "veto_token")).toEqual([]);
  });

  it("two drafts cannot share a token, and any number may hold none", () => {
    insertDraft({ columns: { veto_token_hash: "'shared-hash'" } });
    expect(raises(`insert into drafts (opportunity_id, site_id, state, title, veto_token_hash) values ('${OPPORTUNITY_ID}', '${SITE_ID}', 'in_review', 'A page', 'shared-hash');`)).toBe(
      true
    );
    // The index is partial: a draft with no link is not a draft sharing one.
    expect(() => insertDraft()).not.toThrow();
    expect(() => insertDraft()).not.toThrow();
  });
});

describe("the settings save is one statement", () => {
  /** `save_publishing_settings`, called the way the settings leaf calls it. */
  function save(opts: { siteId?: string; drafts: string }): string {
    const { siteId = SITE_ID, drafts } = opts;
    const [row] = psqlRows(
      `select save_publishing_settings('${siteId}'::uuid, 48, '07:30'::time, 'Europe/London', '${drafts}'::jsonb);`
    );
    return row?.[0] ?? "";
  }

  it("it writes the three values and the drafts' deadlines in one call", () => {
    const id = insertDraft({ columns: { told: `'{"kind":"first"}'::jsonb` } });
    const touched = save({
      drafts: `[{"draft_id":"${id}","veto_deadline":"2026-10-01T09:00:00Z","clear_told":false}]`,
    });
    expect(touched).toBe("1");
    expect(psqlRows(`select veto_hours, publish_time, timezone from sites where id = '${SITE_ID}';`)).toEqual([
      ["48", "07:30:00", "Europe/London"],
    ]);
    expect(psqlRows(`select veto_deadline at time zone 'UTC' from drafts where id = '${id}';`)).toEqual([
      ["2026-10-01 09:00:00"],
    ]);
  });

  it("it clears the telling rather than sending one, and only where the caller said to", () => {
    const kept = insertDraft({ columns: { told: `'{"kind":"kept"}'::jsonb` } });
    const cleared = insertDraft({ columns: { told: `'{"kind":"cleared"}'::jsonb` } });
    save({
      drafts:
        `[{"draft_id":"${kept}","veto_deadline":"2026-10-02T09:00:00Z","clear_told":false},` +
        `{"draft_id":"${cleared}","veto_deadline":"2026-10-02T09:00:00Z","clear_told":true}]`,
    });
    expect(psqlRows(`select told ->> 'kind' from drafts where id = '${kept}';`)).toEqual([["kept"]]);
    expect(psqlRows(`select coalesce(told ->> 'kind', 'null') from drafts where id = '${cleared}';`)).toEqual([
      ["null"],
    ]);
  });

  it("it re-implements none of REQ-073 c4's rules — the deadlines arrive computed", () => {
    // The four rules live in `newVetoDeadline`. A second copy in PL/pgSQL
    // is the copy that drifts; the function names no mode and no window.
    expect(bodyContains("save_publishing_settings", "copilot")).toBe(false);
    expect(bodyContains("save_publishing_settings", "autopilot")).toBe(false);
    expect(bodyContains("save_publishing_settings", "interval ''")).toBe(false);
  });

  it("a page that enters review between the save's read and its write keeps its whole window", async () => {
    const id = insertDraft({ state: "generating" });
    applyEnvFixture();
    Object.assign(process.env, { SUPABASE_URL: REST_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY });
    reloadRestSchema();
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/rpc/save_publishing_settings")) psql(["-c", `update drafts set state = 'in_review', veto_deadline = '2026-10-05T09:00:00Z' where id = '${id}';`]);
      return loopbackFetch(input, init);
    });
    const { savePublishingSettings } = await import("@/lib/publish/settings");
    const saved = await savePublishingSettings(SITE_ID, { publishTime: "10:00" }, { kind: "customer", userId: "u" }, new Date("2026-10-04T09:00:00Z"));
    vi.unstubAllGlobals();
    expect(saved).toMatchObject({ ok: true, settings: { publishTime: "10:00" } });
    expect(psqlRows(`select state, veto_deadline at time zone 'UTC' from drafts where id = '${id}';`)).toEqual([["in_review", "2026-10-05 09:00:00"]]);
  });

  it.each([{ other: true }, { state: "approved" }])("it never reaches another site's draft, or one that left review: %o", (where) => {
    const theirs = insertDraft({ ...where, columns: { told: `'{"kind":"theirs"}'::jsonb` } });
    const touched = save({
      drafts: `[{"draft_id":"${theirs}","veto_deadline":"2026-10-03T09:00:00Z","clear_told":true}]`,
    });
    expect(touched).toBe("0");
    expect(psqlRows(`select told ->> 'kind' from drafts where id = '${theirs}';`)).toEqual([["theirs"]]);
    expect(psqlRows(`select veto_deadline is null from drafts where id = '${theirs}';`)).toEqual([["t"]]);
  });
});
