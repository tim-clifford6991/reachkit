// One free page a lead, once. The job's, never the visitor's request. Nothing is recorded as delivered that was not.
import { leadStore } from "./store";

const FAILURES = ["no-page-to-write", "writing-failed", "writing-refused", "delivery-failed"] as const;

/** The ways a page failed to arrive, as a lead's row names them. */
export type FirstPageFailure = (typeof FAILURES)[number];

export type DeliveryOutcome =
  | { delivered: "page" }
  | { delivered: "unavailable-notice"; cause: FirstPageFailure }
  | { delivered: "none"; cause: FirstPageFailure };

/** A stored cause, or the window closing where none was stored. */
export function asFailure(value: string | null): FirstPageFailure {
  return FAILURES.find((cause) => cause === value) ?? "delivery-failed";
}

export async function deliverFirstPage(leadId: string, now = new Date()): Promise<DeliveryOutcome> {
  const read = await leadStore().readLead(leadId);
  if (!read.ok) return { delivered: "none", cause: "delivery-failed" };
  if (read.lead === null) return { delivered: "none", cause: "no-page-to-write" };

  const { lead } = read;
  // Terminal states are answered from the row, so a second call sends no second page.
  if (lead.first_page_state === "sent") return { delivered: "page" };
  if (lead.first_page_state === "notice_sent") return { delivered: "unavailable-notice", cause: asFailure(lead.first_page_failure) };
  if (lead.first_page_state === "abandoned" || !lead.flow) return { delivered: "none", cause: asFailure(lead.first_page_failure) };

  return (await import("@/lib/free-page/deliver")).deliverFlowPage(lead, now);
}
