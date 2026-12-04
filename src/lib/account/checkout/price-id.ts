// The Stripe Price a subscription started at a moment is sold: the launch Price before `LAUNCH_ENDS_AT`, the list Price from it.
import { LAUNCH_ENDS_AT } from "@/lib/config/constants";
import { env } from "@/lib/config/env";

export function priceIdAt(at: Date): string {
  return at.getTime() < Date.parse(LAUNCH_ENDS_AT) ? env.STRIPE_PRICE_ID : env.STRIPE_LIST_PRICE_ID;
}
