// Pricing's one control: start checkout with no account asked first, and land on the vendor or on the refused line.
"use server";

import { captureAfterResponse } from "@/lib/analytics";
import { startCheckoutFrom } from "@/lib/account/checkout/session";
import { PRICING_PATH } from "./state";

export async function startCheckout(): Promise<void> {
  // A scanless press is about no one, so its subject is the surface itself.
  captureAfterResponse("start_pressed", { subject: "pricing", surface: "pricing" });
  await startCheckoutFrom({ kind: "pricing" }, PRICING_PATH);
}
