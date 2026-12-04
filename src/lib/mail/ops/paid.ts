// The owner's paid notice: who paid and whether they are a launch customer, a line in the next daily digest.
// Never throws: provisioning has finished before this runs, and a notice that fails must not undo or retry it.
import { planOf } from "@/lib/account/billing";
import { tellOwner } from "./incident";

/** One digest row; the caller tells it once, from the payment's first provisioning only. */
export async function reportPaid(a: { subscriptionId: string | null; domain: string | null }): Promise<void> {
  try {
    const plan = await planOf(a.subscriptionId);
    await tellOwner("paid", [`${a.domain ?? "no domain yet"}${plan?.launch === true ? " launch customer" : ""}`]);
  } catch (error) {
    console.warn(JSON.stringify({ event: "ops_paid_mail", outcome: "threw", detail: String(error) }));
  }
}
