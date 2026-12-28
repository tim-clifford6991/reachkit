// Stripe's test-mode events, at an address of their own and with a secret of their own: they reach the owner's test customer
// and no other account. Like the address beside it, it verifies nothing and hands over the bytes it received.
import { handleStripeWebhook } from "@/lib/account/provisioning/webhook";
import { adapter } from "../../_adapter";

export const POST = adapter("/api/stripe/test-webhook", async (request: Request) => {
  const rawBody = Buffer.from(await request.arrayBuffer());
  const result = await handleStripeWebhook(rawBody, request.headers.get("stripe-signature") ?? "", "test");
  return new Response(null, { status: result.handled ? 200 : 400 });
});
