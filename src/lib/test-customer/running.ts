// Which test customer is running, from Start to Delete. Every exception made for it asks here: an address that only looks like one gets nothing.
import { dbAdmin } from "@/lib/db";
import { isTestCustomer, MARK_LIKE } from "./mark";

/** The running test customer's domain, or `null` with none. Throws where it cannot be read. */
export async function runningTestDomain(): Promise<string | null> {
  const { data, error } = await dbAdmin().from("scans").select("domain").like("domain", MARK_LIKE).is("site_id", null).order("created_at").order("id").limit(1);
  if (error !== null) throw new Error(`test customer: ${error.message}`);
  const domain = data[0]?.domain;
  return isTestCustomer(domain) ? domain! : null;
}

/** Whether a website is the running test customer's. No other website costs the read. */
export async function isRunningTest(domain: string | null | undefined): Promise<boolean> {
  return isTestCustomer(domain) && domain === (await runningTestDomain());
}
