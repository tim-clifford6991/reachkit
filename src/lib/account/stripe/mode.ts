// The one place that says which Stripe mode a payment or an account belongs to, and refuses one that crosses.
// Stripe's test mode is the owner's test customer's alone: a payment is in it only where the owner's page started that very
// checkout for the test customer running now, and an account only where such a payment opened it.
import { isOwnerAlias, ownerAlias } from "@/lib/account/owner";
import { dbAdmin } from "@/lib/db";
import { opsEvents } from "@/lib/ops/events";
import { isTestCustomer, MARK_LIKE } from "@/lib/test-customer/mark";
import type { StripeMode } from "./client";

const TEST_SESSION = "cs_test_";

interface Holder {
  readonly email: string;
  readonly checkout_session_id: string | null;
}

/** The running test customer's domain, or `null` with none. Throws where it cannot be read. */
async function runningTestDomain(): Promise<string | null> {
  const { data, error } = await dbAdmin().from("scans").select("domain").like("domain", MARK_LIKE).is("site_id", null).order("created_at").order("id").limit(1);
  if (error !== null) throw new Error(`test customer: ${error.message}`);
  const domain = data[0]?.domain;
  return isTestCustomer(domain) ? domain! : null;
}

/** Whether an address is the running test customer's. No customer's address costs the read. */
export async function isTestAddress(email: string): Promise<boolean> {
  if (!isOwnerAlias(email)) return false;
  const domain = await runningTestDomain();
  return domain !== null && ownerAlias(domain).toLowerCase() === email.toLowerCase();
}

/** The mode a checkout session was opened in: `test` only for one the owner started for the running test customer. */
export async function sessionMode(sessionId: string): Promise<StripeMode> {
  if (!sessionId.startsWith(TEST_SESSION)) return "main";
  const [started] = await opsEvents("test_checkout", { read: sessionId }, { limit: 1 });
  return started !== undefined && started.code === (await runningTestDomain()) ? "test" : "main";
}

/** The mode every Stripe call for an account is made in. */
export function accountMode(account: Holder): StripeMode {
  return account.checkout_session_id?.startsWith(TEST_SESSION) === true && isOwnerAlias(account.email) ? "test" : "main";
}

/** Whether what Stripe sent or holds (`livemode`), read with `mode`'s key, may not touch this account: a test one reaches only
 *  the running test customer, and a main one never does. An account opened by a live payment refuses anything not live. */
export async function crossesMode(mode: StripeMode, livemode: boolean | undefined, account: Holder | null): Promise<boolean> {
  if (account === null) return false;
  if (accountMode(account) !== mode) return true;
  if (mode === "test") return livemode !== false || !(await isTestAddress(account.email));
  return livemode !== true && account.checkout_session_id?.startsWith("cs_live_") === true;
}
