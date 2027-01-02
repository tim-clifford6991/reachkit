// src/lib/account/checkout/origin.ts — BUILD §13
//
// Where the buyer came from, and whether checkout may start from there.
//
// §13: "Stripe Checkout from the report (scan id in metadata) or any price surface (scanless — no
// fabricated scan id)." The `pricing` arm carries no `scanId` field at all, so a scanless surface
// cannot fabricate one: that sentence is a property of this type rather than of a call site's
// discipline.
//
// The scan's status is re-read here, server-side, rather than trusted from
// whatever the page thought when it rendered: a tab left open while a scan
// was still running would otherwise start checkout against a report that
// does not exist. A `degraded` pass still produced a report, so it resolves
// like `done`.
import { isTestCustomer } from "@/lib/test-customer/mark";
import { isDomainRemoved } from "@/lib/scan/removal";
import { isRunningTest } from "@/lib/test-customer/running";
import { accountStore, type ScanStatus } from "../store";

/** The name a website's checkout sells, as its customer saw it: whole euros, and the registry's own dollars behind them. */
export interface SoldName {
  /** The start it was chosen in (`src/lib/site-start`), and its order's id. */
  readonly start: string;
  readonly name: string;
  readonly first: number;
  readonly later: number;
  readonly usd: number;
  readonly nextUsd: number;
}

/** Where the buyer came from; `restart` is an ended account starting again on its own Stripe customer. */
export type CheckoutOrigin =
  | { kind: "report"; scanId: string }
  | { kind: "pricing" }
  /** A written free first page: `email` only where this buyer proved it theirs, since Stripe's page shows it. */
  | { kind: "first-page"; scanId: string; email: string | null; title: string }
  /** `site`: the ended subscription had the site's line, so the new one has it too. */
  | { kind: "restart"; userId: string; customerId: string; site?: boolean }
  /** A business with no website: the one checkout that sells the site and its name beside the pages. `name` is null only on a payment whose checkout sold none. */
  | { kind: "site"; email: string; name: SoldName | null }
  /** The owner's running test customer (`src/lib/test-customer/checkout.ts`): the one origin in Stripe's test mode. */
  | { kind: "test"; scanId: string; email: string; title: string };

export type ResolvedOrigin =
  | { ok: true; scanId: string | null }
  | { ok: false; reason: "origin_scan_incomplete" | "sold" };

/** The statuses that mean a report exists to buy from. Written as a set
 *  over the whole union so a fifth status is a decision, never a default
 *  branch that quietly admits it. */
const HAS_REPORT: Readonly<Record<ScanStatus, boolean>> = Object.freeze({
  running: false,
  done: true,
  degraded: true,
  failed: false,
});

/** A website is sold once: its customer signs in, whatever page of ours is still open. `null` while it is for sale; unread, a later press may find it so. */
async function soldOr(domain: string): Promise<Extract<ResolvedOrigin, { ok: false }> | null> {
  const read = await accountStore().domainHeld(domain);
  return !read.ok ? { ok: false, reason: "origin_scan_incomplete" } : read.by.length > 0 ? { ok: false, reason: "sold" } : null;
}

export async function resolveOrigin(origin: CheckoutOrigin): Promise<ResolvedOrigin> {
  if (origin.kind === "test" || origin.kind === "first-page") {
    const read = await accountStore().scan(origin.scanId), domain = read.ok ? read.scan?.domain : undefined;
    // Test mode is the running test customer's alone, and no live checkout is ever for one, nor for a website that was taken down.
    const allowed = domain !== undefined && (origin.kind === "test" ? await isRunningTest(domain) : !isTestCustomer(domain) && !(await isDomainRemoved(domain).catch(() => true)));
    return allowed ? ((await soldOr(domain)) ?? { ok: true, scanId: origin.scanId }) : { ok: false, reason: "origin_scan_incomplete" };
  }
  // A price surface resolves with no read at all: there is nothing to check
  // and nothing a read could supply.
  if (origin.kind !== "report") return { ok: true, scanId: null };

  const read = await accountStore().scan(origin.scanId);
  // An unreadable store and a missing scan are both "no report we can see",
  // and neither may start a checkout that claims one.
  if (!read.ok || read.scan === null) return { ok: false, reason: "origin_scan_incomplete" };
  // No live card is ever taken for the test customer.
  if (!HAS_REPORT[read.scan.status] || isTestCustomer(read.scan.domain)) return { ok: false, reason: "origin_scan_incomplete" };

  return (await soldOr(read.scan.domain)) ?? { ok: true, scanId: origin.scanId };
}
