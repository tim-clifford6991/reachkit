// The Stripe checkouts of the last days, read for the mail about an unfinished one and for what may be forgotten.
import { stripe } from "@/lib/account/stripe/client";

// Longer than an unpaid checkout is answered in, so one paid earlier in the week under another address still counts as paid.
const CHECKOUT_LOOKBACK_S = 8 * 86_400;
const CHECKOUT_PAGES = 10;

/** One Checkout of the last 8 days, whatever became of it. */
export interface Checkout {
  readonly scanId: string | null;
  /** The address it was opened or paid with. */
  readonly email: string | null;
  readonly status: string | null;
  readonly createdAt: number;
  readonly endsAt: number;
}

/** Every Checkout of the last 8 days; `whole` is false where there were more than one run reads. `null` where Stripe could not be read. */
export async function readCheckouts(now: Date): Promise<{ list: readonly Checkout[]; whole: boolean } | null> {
  const list: Checkout[] = [];
  let page = 0;
  try {
    let after: string | undefined;
    // A page that fails or times out throws out of the loop, so a hung Stripe costs one timeout a run.
    for (; page < CHECKOUT_PAGES; page += 1) {
      const params = { created: { gte: Math.floor(now.getTime() / 1000) - CHECKOUT_LOOKBACK_S }, limit: 100, ...(after === undefined ? {} : { starting_after: after }) };
      // A failed read only drops the reason, so it fails fast rather than retrying.
      const read = await stripe().checkout.sessions.list(params, { timeout: 10_000, maxNetworkRetries: 0 });
      for (const session of read.data) {
        const email = session.customer_details?.email ?? session.customer_email ?? null;
        list.push({ scanId: session.metadata?.scanId ?? null, email, status: session.status, createdAt: session.created * 1000, endsAt: session.expires_at * 1000 });
      }
      after = read.data.at(-1)?.id;
      if (read.has_more !== true || after === undefined) return { list, whole: true };
    }
  } catch {
    // The reason is dropped quietly in the mail, so a dead read must show in the runtime logs.
    console.log(JSON.stringify({ event: "lead_sequence", outcome: "checkout-read-failed", pagesRead: page }));
    return null;
  }
  return { list, whole: false };
}

/** When each report's Checkout was opened and not paid in the last 8 days, by scan id; `null` where Stripe could not be read.
 *  A report with any paid session has none, so a buyer is never told they did not finish. */
export async function openedCheckouts(now: Date): Promise<ReadonlyMap<string, readonly number[]> | null> {
  const read = await readCheckouts(now);
  if (read === null) return null;
  const opened = new Map<string, number[]>();
  for (const { scanId, status, createdAt } of read.list) if (scanId !== null && status !== "complete") opened.set(scanId, [...(opened.get(scanId) ?? []), createdAt]);
  for (const { scanId, status } of read.list) if (scanId !== null && status === "complete") opened.delete(scanId);
  return opened;
}
