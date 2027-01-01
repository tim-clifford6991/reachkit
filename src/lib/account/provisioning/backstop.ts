// The net under the webhook: a payment that opened no account is provisioned from the session that already paid,
// by the same idempotent `provisionFromPayment`, so there is never a second charge or a second account.
// Its firing means the webhook failed a paying customer, so the owner is told at once, once per checkout.
import { errorNameOf, reportIncident } from "@/lib/mail/ops";
import { tellOwner } from "@/lib/mail/ops/incident";
import { oncePerCheckout } from "./once";
import { provisionFromPayment, type ProvisionResult } from "./provision";

export type BackstopOutcome =
  | { provisioned: true; replay: boolean }
  | { provisioned: false; because: string };

export async function backstopProvision(sessionId: string): Promise<BackstopOutcome> {
  let result: ProvisionResult;
  try {
    result = await provisionFromPayment(sessionId);
  } catch (error) {
    await tellUnprovisioned(sessionId, errorNameOf(error), false);
    throw error;
  }
  // The webhook got there first.
  if (result.duplicate === "replay") return { provisioned: true, replay: true };
  // Neither is a payment owed an account; a second purchase is cancelled and told on its own path.
  const owed = result.duplicate === undefined && result.refused !== "session_not_complete" && result.refused !== "test_mode";
  const unfinished = result.refused ?? (result.retry === true ? "unfinished" : null);
  // A restart opens nothing new: its account is the one that came back.
  if (owed) await tellUnprovisioned(sessionId, unfinished ?? "webhook", result.userId !== null);
  if (result.created) return { provisioned: true, replay: false };
  return { provisioned: false, because: result.duplicate ?? unfinished ?? "unknown" };
}

/** Never throws: a mail that fails must not undo or hide the provisioning it reports. */
async function tellUnprovisioned(checkoutId: string, cause: string, open: boolean): Promise<void> {
  try {
    await oncePerCheckout("payment/unprovisioned", checkoutId, async (event) =>
      (await reportIncident({ occasion: "payment-unprovisioned", checkoutId, cause, open }, checkoutId, event)) ||
      // An open account is not due again, so its line waits for the digest; any other is told on the next tick.
      (open && (await tellOwner("payment-unprovisioned", [`${cause} …${checkoutId.slice(-6)}`], undefined, event)))
    );
  } catch (error) {
    console.warn(JSON.stringify({ event: "payment_unprovisioned_alert_failed", error: errorNameOf(error) }));
  }
}
