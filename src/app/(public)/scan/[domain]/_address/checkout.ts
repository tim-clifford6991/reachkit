// The report's one paying control: start checkout with this report's scan as the origin. Neither argument is trusted;
// the session re-reads the scan and allow-lists the return address. The session and analytics modules load inside the
// action so rendering a report needs no Stripe or deployment bindings.
"use server";

import { parseDomain } from "@/lib/scan/domain";

export async function startReportCheckout(domain: string, scanId: string): Promise<void> {
  const [{ startCheckoutFrom }, { captureAfterResponse }] = await Promise.all([import("@/lib/account/checkout/session"), import("@/lib/analytics")]);
  const parsed = parseDomain(domain);
  // The domain is hashed inside the capture; nothing identifying leaves.
  captureAfterResponse("start_pressed", { subject: parsed.ok ? parsed.domain : scanId, surface: "report" });
  const [path, card] = parsed.ok ? [`/scan/${parsed.domain}`, "start"] : ["/pricing", "offer"];
  await startCheckoutFrom({ kind: "report", scanId }, path, card);
}
