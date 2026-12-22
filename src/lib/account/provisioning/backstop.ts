// The net under the webhook: a payment that opened no account is provisioned from the session that already paid,
// by the same idempotent `provisionFromPayment`, so there is never a second charge or a second account.
// Its firing means the webhook failed a paying customer, so the owner is told at once, once per checkout.
import { claimOwnerMail, errorNameOf, releaseOwnerMail, reportIncident } from "@/lib/mail/ops";
import { tellOwner } from "@/lib/mail/ops/incident";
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
  // A restart opens nothing new: its account is the one it names.
  if (owed) await tellUnprovisioned(sessionId, unfinished ?? "webhook", result.userId !== null);
  if (result.created) return { provisioned: true, replay: false };
  return { provisioned: false, because: result.duplicate ?? unfinished ?? "unknown" };
}

/** Never throws: a mail that fails must not undo or hide the provisioning it reports. */
async function tellUnprovisioned(checkoutId: string, cause: string, open: boolean): Promise<void> {
  try {
    const key = { jobId: "payment/unprovisioned", errorName: checkoutId, day: "1970-01-01" };
    // Where the claim cannot be made the mail still goes: its own key keeps it to one a day.
    const claimed = await claimOwnerMail(key, new Date()).catch(() => null);
    if (claimed === false) return;
    if (await reportIncident({ occasion: "payment-unprovisioned", checkoutId, cause, open }, checkoutId)) return;
    // An open account is not due again, so its line waits for the digest; any other is told on the next tick.
    if (open) await tellOwner("payment-unprovisioned", [`${cause} …${checkoutId.slice(-6)}`]);
    else if (claimed === true) await releaseOwnerMail(key);
  } catch (error) {
    console.warn(JSON.stringify({ event: "payment_unprovisioned_alert_failed", error: errorNameOf(error) }));
  }
}
