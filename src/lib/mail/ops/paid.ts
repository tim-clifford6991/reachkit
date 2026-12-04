// The owner's paid notice: who paid and their founder place, else whether they are a launch customer, a line in the next daily digest.
// Never throws: provisioning has finished before this runs, and a notice that fails must not undo or retry it.
import { planOf } from "@/lib/account/billing";
import { tellOwner } from "./incident";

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
