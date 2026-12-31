// The rows a stored scan is scored again from, and the guarded write of its new score.
import { createHash } from "node:crypto";
import { everyRow } from "@/lib/db/rows";
import { deployedFactsVersion } from "./challenged";
import { checked, factsLoader } from "./fetch-facts";
import type { StoredRead } from "./home-reads";
import type { RescoreStore } from "./rescore-port";
import type { ScanStatus } from "./store";

async function adminClient() {
  const { dbAdmin } = await import("@/lib/db");
  return dbAdmin();
}

/** The database, through `dbAdmin()` imported at the call: a static import would put a database client on every graph this
 *  module is on. A read's stored facts are trusted at the deployed version alone; with none, they are derived from its payload and not kept. */
export function databaseRescore(): RescoreStore {
  const factsById = factsLoader(adminClient, deployedFactsVersion());
  return {
    async report(scan) {
      const db = await adminClient();
      // As text, so its checksum is taken over the bytes the write is guarded by.
      const row = checked(await db.from("scans").select("status, score, drivers, report::text").eq("id", scan.id))[0];
      if (row === undefined || row.report === null) return null;
      return { ...scan, status: row.status as ScanStatus, score: row.score, drivers: row.drivers, md5: createHash("md5").update(row.report).digest("hex"), report: JSON.parse(row.report) as unknown };
    },
    async homeReads(domain) {
      const db = await adminClient();
      const rows = checked(await db.from("fetches").select("id, source, created_at").in("source", ["egress.safeFetch", "on_page/instant_pages"]).eq("cache_key", `https://${domain}/`)) ?? [];
      const found = await factsById(rows.map((r) => r.id));
      return rows.flatMap((r) => {
        const facts = found.get(r.id);
        return facts === undefined ? [] : [{ source: r.source as StoredRead["source"], created_at: r.created_at, facts }];
      });
    },
    async profiles(domains) {
      const db = await adminClient();
      return checked(await everyRow((part) => db.from("site_profiles").select("domain, site_name, home_title:inventory->0->>title").in("domain", part).order("domain"), domains));
    },
    async writeScan(w) {
      const { writeRescored } = await import("./store");
      return writeRescored(await adminClient(), w);
    },
  };
}
