// The owner's lines about customers in the next daily digest. New: who paid and their founder place, else whether they are a launch customer. Cancelled and card failed: which.
// Never throws: provisioning has finished before this runs, and a notice that fails must not undo or retry it.
import { planOf } from "@/lib/account/billing";
import { tellOnce, tellOwner } from "./incident";

/** One digest row; the caller tells it once, from the payment's first provisioning only. */
export async function reportPaid(a: { place: number | null; subscriptionId: string | null; domain: string | null }): Promise<void> {
  try {
    const plan = a.place === null ? await planOf(a.subscriptionId) : null;
    const tail = a.place !== null ? ` founder place ${a.place}` : plan?.launch === true ? " launch customer" : "";
    await tellOwner("paid", [`${a.domain ?? "no domain yet"}${tail}`]);
  } catch (error) {
    console.warn(JSON.stringify({ event: "ops_paid_mail", outcome: "threw", detail: String(error) }));
  }
}

/** Named by the id Stripe finds them by. Once a customer and day: Stripe sends one change as several events, at the same moment. */
export const reportCustomer = (what: "cancelled" | "card-failed", customerId: string): Promise<boolean> => tellOnce(what, customerId, (event) => tellOwner(what, [customerId], undefined, event));
