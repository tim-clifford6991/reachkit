// tests/db/substrate.ts — where the live-schema suites get the substrate
// from (issue #224).
//
// **Read once, at import.** `scripts/db-substrate/up.sh` exports
// `REACHKIT_DB_NAME` and `SUPABASE_URL` for the run that owns them. Without
// them nothing answers, so a run never reaches another run's database.
//
// Not a live-schema suite itself: this file is imported by them, runs no
// test and touches no database at import.
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";

/** Where the substrate listens. `RK_DB_PORT` lets two engineers each run
 *  their own server; unset, it is the one CI uses. */
export const DB_HOST = "127.0.0.1";
export const DB_PORT = process.env.RK_DB_PORT ?? "5432";
export const DB_USER = "reachkit";
export const DB_PASSWORD = "reachkit";

/** This run's database. `up.sh` names it after the worktree so two runs
 *  cannot wipe each other. */
export const DB_NAME = process.env.REACHKIT_DB_NAME ?? "no_run_is_up";

/** The REST façade in front of it — what a Supabase client is pointed at. */
export const REST_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:9";

/** The same connection string `env.ts` would be given for this run. */
export const DATABASE_URL = `postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}`;

/**
 * `psql` against this run's database.
 */
export function psql(args: string[], input?: string): string {
  return execFileSync("psql", ["-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, "-d", DB_NAME, "-q", ...args], {
    env: { ...process.env, PGPASSWORD: DB_PASSWORD },
    encoding: "utf8",
    ...(input === undefined ? {} : { input }),
    maxBuffer: 10 * 1024 * 1024,
  });
}

/** One query, as rows of unquoted columns — `psql -Atc`, split. */
export function psqlRows(sql: string): string[][] {
  return psql(["-v", "ON_ERROR_STOP=1", "-Atc", sql])
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.split("|"));
}

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../supabase/migrations");

export function resetSchema(): void {
  psql(["-v", "ON_ERROR_STOP=1", "-c", "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;"]);
}

/** The whole schema: the starting file, then every later migration in file order, in one `psql` process. */
export function applyMigrations(): void {
  const files = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).sort();
  psql(["-v", "ON_ERROR_STOP=1", ...files.flatMap((file) => ["-f", path.join(MIGRATIONS_DIR, file)])]);
}

// ── The keys PostgREST accepts ───────────────────────────────────────────
//
// HS256, hand-rolled with `node:crypto` — no dependency beyond the repo's
// existing manifest, which is the note every copy of this carried.

/** The secret the substrate's PostgREST verifies against. */
export const JWT_SECRET = "reachkit-scratch-jwt-secret-at-least-32-chars-long";

/** An hour from now, in seconds — every key these suites mint is short-lived
 *  and minted at import. */
function anHourFromNow(): number {
  return Math.floor(Date.now() / 1000) + 3600;
}

function base64url(input: Buffer): string {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function signJwt(claims: Record<string, unknown>): string {
  const header = base64url(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = base64url(Buffer.from(JSON.stringify(claims)));
  const signingInput = `${header}.${payload}`;
  const signature = base64url(createHmac("sha256", JWT_SECRET).update(signingInput).digest());
  return `${signingInput}.${signature}`;
}

export const ANON_KEY = signJwt({ role: "anon", iss: "supabase", exp: anHourFromNow() });
export const SERVICE_ROLE_KEY = signJwt({
  role: "service_role",
  iss: "supabase",
  exp: anHourFromNow(),
});

/** Returns once PostgREST answers from the schema as it is now. The probe is new each time: a table an earlier suite
 *  also had is answered from the old cache, and an insert moments later is refused for a column that cache lacks. */
export function reloadRestSchema(): void {
  const probe = `reloaded_${randomUUID().replaceAll("-", "")}`;
  psql(["-v", "ON_ERROR_STOP=1", "-c", `create function public.${probe}() returns int language sql stable as 'select 1'; grant execute on function public.${probe}() to service_role; notify pgrst, 'reload schema';`]);
  const status = () => execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-H", `Authorization: Bearer ${SERVICE_ROLE_KEY}`, `${REST_URL}/rest/v1/rpc/${probe}`], { encoding: "utf8" });
  for (const deadline = Date.now() + 10_000; status() !== "200"; execFileSync("sleep", ["0.05"])) if (Date.now() > deadline) throw new Error("PostgREST never served the new schema");
  psql(["-v", "ON_ERROR_STOP=1", "-c", `drop function public.${probe}();`]);
}

/** A signed-in customer's own key — RLS reads `sub`. */
export function userJwt(userId: string): string {
  return signJwt({ role: "authenticated", sub: userId, iss: "supabase", exp: anHourFromNow() });
}

/** A `fetch` that reaches only this box, through `curl`: `tests/setup.ts`
 *  refuses the real one process-wide, and a Supabase client takes no hook. */
export function loopbackFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  if (!/^https?:\/\/127\.0\.0\.1(:\d+)?\//.test(url)) {
    return Promise.reject(new Error(`loopbackFetch refuses non-loopback URL: ${url}`));
  }
  const headerEntries: [string, string][] = [];
  if (init.headers) {
    new Headers(init.headers as HeadersInit).forEach((value, key) => headerEntries.push([key, value]));
  }
  const bodyText = typeof init.body === "string" ? init.body : init.body ? String(init.body) : undefined;
  const args = ["-s", "-i", "-X", init.method ?? "GET"];
  for (const [key, value] of headerEntries) args.push("-H", `${key}: ${value}`);
  if (bodyText !== undefined) args.push("--data-binary", "@-");
  args.push(url);

  const raw = execFileSync("curl", args, { input: bodyText, maxBuffer: 10 * 1024 * 1024 });
  const separator = Buffer.from("\r\n\r\n");
  const separatorIndex = raw.indexOf(separator);
  const headerLines = raw.subarray(0, separatorIndex).toString("utf8").split("\r\n");
  const responseHeaders = new Headers();
  for (const line of headerLines.slice(1)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    responseHeaders.append(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }
  const status = Number((headerLines[0] ?? "").split(" ")[1] ?? "599");
  // A null-body status (PostgREST's 204 to an update with no `.select()`) takes no body, not even an empty one.
  const body = [101, 103, 204, 205, 304].includes(status) ? null : raw.subarray(separatorIndex + separator.length);
  return Promise.resolve(new Response(body, { status, headers: responseHeaders }));
}
