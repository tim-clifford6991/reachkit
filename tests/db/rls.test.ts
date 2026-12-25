// No session reaches a table: row-level security is on for each, and neither session role holds a privilege on any.
// The app's one way in is `dbAdmin()`. Checked on the full schema, so a table the next migration adds is covered.
import { afterAll, beforeAll, expect, it } from "vitest";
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

beforeAll(() => {
  resetSchema();
  // The project's own default: a new table is granted to all three roles.
  run("alter default privileges in schema public grant all on tables to anon, authenticated, service_role;");
  applyMigrations();
});
afterAll(() => resetSchema());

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
