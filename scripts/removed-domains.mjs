// The takedown list, read once per build so a removed report's address answers 410 with no read per request (SPEC §2).
import { createClient } from "@supabase/supabase-js";

// A ceiling, not a filter: past it the routes table outgrows what a rewrite list should hold, so the build stops.
const MAX = 2000;
const DOMAIN = /^[a-z0-9.-]+$/;

/** Every removed domain. An unanswered read is an empty list and one log line, so a failed read never removes a live report. */
export async function removedDomains() {
  let rows;
  try {
    const client = createClient(process.env.SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }) },
    });
    const { data, error } = await client.from("domain_blocks").select("domain").limit(MAX + 1);
    if (error) throw new Error(error.message);
    rows = data ?? [];
  } catch (e) {
    console.log(JSON.stringify({ event: "removed_domains_unread", reason: e instanceof Error ? e.message : String(e) }));
    return [];
  }
  if (rows.length > MAX) throw new Error(`domain_blocks holds more than ${MAX} rows: raise the ceiling in scripts/removed-domains.mjs`);
  // Only a canonical domain can reach a report address, and only such a string is a literal route source.
  return rows.map((row) => String(row.domain).toLowerCase()).filter((d) => DOMAIN.test(d));
}
