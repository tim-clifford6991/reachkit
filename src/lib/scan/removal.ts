// BUILD §4.1: the one read of the removal table, so admission, the correction offer and a removed address's status cannot disagree.
// It also answers whether a site holds a domain, which the claim, the retry, the correction and the report address ask alike.
// Apart from `admission.ts` because the middleware runs on the Edge runtime, which lacks the `node:crypto` admission imports; this imports only the database client.
// It never writes. It throws on an unanswerable read, and each caller decides what that means: a scan, a retry and a correction refuse.
import { dbAdmin } from "@/lib/db";

// Named once, so every read of the takedown list is in this file.
const TABLE = "domain_blocks";

/** Whether this domain's report was taken down on the site owner's written
 *  request. One indexed read. */
export async function isDomainRemoved(domain: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from(TABLE)
    .select("domain")
    .eq("domain", domain)
    .limit(1);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

/** Whether anyone holding the address can read a report of the domain: its current free scan, unless it was taken down. */
export async function hasPublicReport(domain: string): Promise<boolean> {
  const [removed, { data, error }] = await Promise.all([
    isDomainRemoved(domain),
    dbAdmin().from("scans").select("id").eq("domain", domain).eq("tier", "free").is("is_current", true).not("report", "is", null).limit(1),
  ]);
  if (error) throw new Error(`hasPublicReport: ${error.message}`);
  return !removed && data.length > 0;
}

/** Whether a customer's site holds this domain: its report and profile are the paid pass's, so no free pass, retry or correction measures it. */
export async function siteHolds(domain: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("id").eq("domain", domain).limit(1);
  if (error) throw new Error(`siteHolds: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** Whether any scan holds a report of the domain, a paid one too since the app draws its own site's logo, or one is running, the takedown list aside: the logo route
 *  asks `isDomainRemoved` beside it, so a takedown takes the picture down with the report. */
export async function hasReportOrScan(domain: string): Promise<boolean> {
  const [report, running] = await Promise.all([
    dbAdmin().from("scans").select("id").eq("domain", domain).not("report", "is", null).limit(1),
    dbAdmin().from("scans").select("id").eq("domain", domain).eq("status", "running").limit(1),
  ]);
  const error = report.error ?? running.error;
  if (error) throw new Error(`removal: could not read ${domain}'s scans: ${error.message}`);
  return (report.data?.length ?? 0) + (running.data?.length ?? 0) > 0;
}
