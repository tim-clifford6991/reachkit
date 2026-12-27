// BUILD §4.2 — one insert, confirmed only after it commits; the argument type admits an email
// address and nothing else. Fails closed, unlike the scan limiter: telling a founder their address
// was taken when it was not costs them the page. No model on the visitor's request; the page is
// written in the job. The one vendor call is the stored report's mail (SPEC §8). A suppressed
// address still gets a new domain's page, via `stoppable: false`, so no suppression check belongs
// here.
import { ownerAlias } from "@/lib/account/owner";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { flowOpen } from "@/lib/free-page/turn";
import { takeLimits } from "@/lib/limits";
import type { NetworkKey } from "@/lib/scan/admission";
import { oweMail } from "../unsent";
import { mailReport, scanKeyOf } from "./report";
import { leadStore } from "./store";
import { normaliseAddress } from "./suppress";

/** Form only: one `@`, a dot in the domain, no whitespace. Deliverability is the send's question; anything stricter refuses real addresses. */
export const ADDRESS_FORM = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export type CaptureResult =
  /** `fresh` is a new row, whose first page the caller queues after answering. */
  | { captured: true; leadId: string; fresh: boolean }
  | { captured: false; reason: "invalid-address" | "unavailable" | "limited" };

/** `network` is the request's hashed client address, never a field the visitor sends. */
export async function captureLead(a: {
  scanId: string;
  email: string;
  network: NetworkKey;
}): Promise<CaptureResult> {
  const email = normaliseAddress(a.email);
  if (!ADDRESS_FORM.test(email)) return { captured: false, reason: "invalid-address" };

  // Counted before the scan read, so an unknown scan id costs the same as a known one and a flood mails nobody.
  if (!(await takeLimits("lead", { network: a.network, email, scanId: scanKeyOf(a.scanId) }))) {
    return { captured: false, reason: "limited" };
  }

  const store = leadStore();

  // The domain is written onto the lead and read-only after: the sequence's natural key is `(lower(email), domain)`,
  // and a unique index cannot reach through `scan_id` to `scans.domain`.
  const scan = await store.scanDomain(a.scanId);
  // The lead is captured on the domain's public report, whichever of its scans the request named.
  const free = scan.ok && scan.domain !== null ? await store.publicScan(scan.domain) : null;
  if (!scan.ok || scan.domain === null || !free?.ok || free.scanId === null) {
    // Unreadable and missing scans are both `unavailable` to the visitor; the logged cause keeps them apart for us.
    console.warn(
      JSON.stringify({
        event: "lead_capture_refused",
        cause: scan.ok && free?.ok !== false ? "scan-absent" : "scan-unreadable",
        scanId: a.scanId,
      })
    );
    return { captured: false, reason: "unavailable" };
  }

  if (isTestCustomer(scan.domain) && email !== normaliseAddress(ownerAlias(scan.domain))) return { captured: false, reason: "invalid-address" };

  // Once the free page is open a report asks for none of its own; the owner's walk still does.
  if (flowOpen() && !isTestCustomer(scan.domain)) return { captured: false, reason: "unavailable" };

  const scanId = free.scanId;

  // Read before this lead's row exists: an address asking again on one scan keeps its one lead, page and mail.
  const earlier = await store.leadsForAddress(email);
  const same = earlier.ok ? earlier.leads.find((lead) => lead.scan_id === scanId) : undefined;
  if (same !== undefined) return { captured: true, leadId: same.id, fresh: false };

  const inserted = await store.insertLead({
    scanId,
    email,
    domain: scan.domain.toLowerCase(),
  });
  if (!inserted.ok) {
    console.warn(JSON.stringify({ event: "lead_capture_refused", cause: "insert-failed" }));
    return { captured: false, reason: "unavailable" };
  }

  if (inserted.known) return { captured: true, leadId: inserted.id, fresh: false };

  // A report mail that does not go is stored for the maintenance tick and never refuses the lead.
  const unsent = earlier.ok ? await mailReport({ scanId, email }) : "store";
  if (unsent !== null) await oweMail({ mail: "report", id: inserted.id }, unsent);

  // Last statement in the function, and after the write: the row exists.
  return { captured: true, leadId: inserted.id, fresh: true };
}
