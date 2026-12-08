// The Stripe Price a subscription started at a moment is sold: the launch Price in the launch phase, the list Price after it.
import { phaseAt } from "@/lib/account/offer/launch";
import { env } from "@/lib/config/env";

export function priceIdAt(at: Date): string {
  return phaseAt(at).phase === "launch" ? env.STRIPE_PRICE_ID : env.STRIPE_LIST_PRICE_ID;
}
