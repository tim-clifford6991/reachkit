// src/jobs/lead-first-page.ts — SPEC §2, BUILD §4.2
//
// A captured lead sends this event, so its free page is written and mailed
// within minutes rather than on the next `lead/nurture` tick. The tick stays
// the retry: an event the platform declines is never re-delivered, and a
// lead this run served is terminal on its row, so the tick sends nothing twice.
//
// In the kill switch's scope: writing the page spends on a model.
import { JOB_SUBJECT_CONCURRENCY, LLM_RUN_THROTTLE } from "@/lib/config/constants";
import { requiredString } from "./payload";
import type { JobDefinition, Outcome } from "./types";

/** `leadId` is the idempotency key, so a second send for the same lead is dropped by the queue; `again` names a later run that is wanted. */
export async function sendFirstPage(leadId: string, again?: string): Promise<void> {
  const { sendJobEvent } = await import("./client");
  await sendJobEvent("lead/first-page", { leadId: again === undefined ? leadId : `${leadId}/${again}` });
}

export const leadFirstPage: JobDefinition = {
  id: "lead/first-page",
  trigger: { kind: "event", event: "lead/first-page" },
  idempotencyKey: ["leadId"],
  concurrency: [{ limit: JOB_SUBJECT_CONCURRENCY }],
  throttle: LLM_RUN_THROTTLE,
  async run(input): Promise<Outcome> {
    const [leadId = "", step] = requiredString(input, "leadId").split("/");
    const deliver = async () => {
      // The owner's page for a contact: its link has no lead, and nobody is mailed.
      if (step === "question" || step === "page") return (await import("@/lib/free-page/owners")).runOwnersPage(leadId, step, input.now);
      const { deliverFirstPage } = await import("@/lib/mail/leads");
      return (await deliverFirstPage(leadId, input.now)).delivered;
    };
    const delivered = input.step === undefined ? await deliver() : await input.step("deliver", deliver);
    // Nothing arrived yet: the tick re-reads the row and tries again inside the lead's window.
    return delivered === "none"
      ? { outcome: "degraded", subjectId: leadId, step: "first-page" }
      : { outcome: "ran", subjectId: leadId };
  },
};
