// The scanless checkout: no account asked first, landing on the vendor or on pricing's refused line. The session and analytics
// modules load inside the action, so the pages that draw a Start need no Stripe or deployment bindings to render.
"use server";

import type { StartSurface } from "@/lib/analytics";
import { PRICING_PATH } from "./state";

/** The surfaces that post this action. */
const SURFACES = ["pricing", "how_it_works", "landing"] as const satisfies readonly StartSurface[];

export async function startCheckout(pressed: (typeof SURFACES)[number]): Promise<void> {
  const [{ startCheckoutFrom }, { captureAfterResponse }] = await Promise.all([import("@/lib/account/checkout/session"), import("@/lib/analytics")]);
  // The argument comes from the browser, so only a listed surface is recorded.
  const surface = SURFACES.find((known) => known === pressed) ?? "pricing";
  // A scanless press is about no one, so its subject is the surface itself.
  captureAfterResponse("start_pressed", { subject: surface, surface });
  await startCheckoutFrom({ kind: "pricing" }, PRICING_PATH, "offer");
}
