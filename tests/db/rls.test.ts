// No session reaches a table: row-level security is on for each, and neither session role holds a privilege on any.
// The app's one way in is `dbAdmin()`. Checked on the full schema, so a table the next migration adds is covered.
// The same for functions: none is executable by a session unless allow-listed, a new one is closed by default, and each pins an empty
// search path. Extension-owned functions are not this schema's to grant (`docs/RUNBOOK.md` §9).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations, psql, psqlRows, resetSchema } from "./substrate";

const run = (sql: string): string => psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
const unprotected = (): string[] =>
  psqlRows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity;").map(([name]) => name!);
const granted = (): string[] =>
  psqlRows(`
    select distinct r.role || ' ' || c.relname from pg_class c
    cross join unnest(array['anon', 'authenticated']) r(role)
    cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r.role, c.oid, p.priv);
  `).map(([name]) => name!);

/** Who may run a function in `public` from a session, and why. A name here
 *  is a decision, not a default. Empty: every caller is `dbAdmin()`. */
const SESSION_EXECUTABLE: ReadonlyMap<string, string> = new Map<string, string>([]);

/** The Postgres default (`PUBLIC` executes every new function) and the
 *  production project's own default privileges in `public`. */
function productionDefaults(): void {
  run(
    "alter default privileges grant execute on functions to public; " +
      "alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;"
  );
}

/** Every function in `public` a session may execute, by name and
 *  arguments — directly or through `PUBLIC`. */
function sessionExecutable(): string[] {
  return psqlRows(`
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       and (has_function_privilege('anon', p.oid, 'execute')
            or has_function_privilege('authenticated', p.oid, 'execute'))
     order by 1;
  `).map((row) => row[0] ?? "");
}

function functionNames(): string[] {
  return psqlRows(`
    select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     order by 1;
  `).map((row) => row[0] ?? "");
}

beforeAll(() => {
  productionDefaults();
  resetSchema();
  productionDefaults();
  // The project's own default: a new table is granted to all three roles.
  run("alter default privileges in schema public grant all on tables to anon, authenticated, service_role;");
  applyMigrations();
});
afterAll(() => {
  // The global `PUBLIC` default is per database, not per schema: put it back
  // so a later suite in this database creates functions as it always has.
  resetSchema();
  run("alter default privileges grant execute on functions to public;");
});

it("every table has row-level security on, and no session role holds a privilege on any table or view", () => {
  expect(unprotected()).toEqual([]);
  expect(granted()).toEqual([]);
});

it("a table the next migration creates is closed to a session and open to the server", () => {
  run("create table widgets (id int);");
  expect(unprotected()).toEqual(["widgets"]);
  expect(granted()).toEqual([]);
  expect(() => run("set role authenticated; select * from widgets;")).toThrow(/permission denied/);
  expect(() => run("set role service_role; select * from widgets;")).not.toThrow();
  run("drop table widgets;");
});

describe("no function in `public` is executable by a session unless allow-listed", () => {
  it("finds the functions the migrations create, and no fewer", () => {
    // A missing name means the sweep is reading the wrong schema and the
    // rule below is checking nothing.
    expect(functionNames()).toEqual(
      expect.arrayContaining([
        "apply_setup_choice",
        "known_content_near",
        "publish_transition",
        "save_publishing_settings",
        "store_current_report",
      ])
    );
  });

  it("`anon` and `authenticated` execute none outside the allow-list", () => {
    const open = sessionExecutable().filter((signature) => !SESSION_EXECUTABLE.has(signature.replace(/\(.*$/, "")));
    expect(open).toEqual([]);
  });

  it.each([...SESSION_EXECUTABLE])("%s is allow-listed with a reason", (_name, reason) => {
    expect(reason.trim()).not.toBe("");
  });

  it("`service_role` — `dbAdmin()` — still executes every one", () => {
    const closed = psqlRows(`
      select p.proname from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and not has_function_privilege('service_role', p.oid, 'execute');
    `);
    expect(closed).toEqual([]);
  });

  it("a session calling one is refused", () => {
    expect(() =>
      run("begin; set local role anon; select take_rate_limits('{}', '{}', '{}', '{}'); commit;")
    ).toThrow(/permission denied for function take_rate_limits/);
  });

  it("a grant to a session is what fails — the mutation this test guards against", () => {
    run("grant execute on function take_rate_limits(text[], text[], integer[], integer[]) to authenticated;");
    try {
      expect(sessionExecutable()).toEqual(["take_rate_limits(p_scopes text[], p_keys text[], p_window_s integer[], p_max integer[])"]);
    } finally {
      run("revoke execute on function take_rate_limits(text[], text[], integer[], integer[]) from authenticated;");
    }
  });
});

describe("a function the next migration creates is closed by default", () => {
  it("is executable by its owner and `service_role`, and by no session", () => {
    run("create function widgets_count() returns int language sql set search_path = '' as $$ select 1 $$;");
    try {
      expect(sessionExecutable()).toEqual([]);
      expect(psqlRows("select has_function_privilege('service_role', 'widgets_count()', 'execute');")).toEqual([["t"]]);
    } finally {
      run("drop function widgets_count();");
    }
  });
});

it("every function pins an empty search path", () => {
  const unpinned = psqlRows(`
    select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       and not coalesce('search_path=""' = any(p.proconfig), false);
  `);
  expect(unpinned).toEqual([]);
});
