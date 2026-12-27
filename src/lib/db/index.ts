// src/lib/db/index.ts — the only way to reach Postgres: `dbAdmin()`, server-only, a module singleton that bypasses RLS.
//
// "A `dbAdmin()` import from a client component is a build error, not a runtime one." The
// `server-only` npm package — Next's canonical mechanism for this — is not a dependency, so the
// build-time half is the eslint rule `local/no-db-admin-in-client` in
// `eslint.config.mjs`. The runtime half — `typeof window`, below — is the separate, independent guard on `dbAdmin()` itself.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/config/env";
import { buildReadOptions, lanedFetch } from "./rest";
import type { Database } from "./types.generated";

export type { Database, Json, TablesInsert, TablesUpdate } from "./types.generated";
/** A stored row of one table. */
export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];

let adminClient: SupabaseClient<Database> | undefined;

/**
 * Server-only: bypasses RLS through the service-role key. A module singleton: the admin client, in
 * server code only. Throws if evaluated where `window` exists (the runtime half of the guard, see
 * the module header for the build-time half).
 */
export function dbAdmin(): SupabaseClient<Database> {
  if (typeof window !== "undefined") {
    throw new Error(
      "src/lib/db/index.ts: dbAdmin() is server-only and cannot be evaluated in a client bundle."
    );
  }
  if (!adminClient) {
    const build = buildReadOptions();
    adminClient = createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: lanedFetch(build?.fetch) },
      ...(build && { db: { retry: build.retry } }),
    });
  }
  return adminClient;
}
