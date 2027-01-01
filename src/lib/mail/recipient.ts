import { hasEnded } from "@/lib/account/billing";
import { dbAdmin } from "@/lib/db";

/** Where a customer's mail goes; `null` once they have left, by deletion or because access ended with no plan running. */
export async function customerAddress(userId: string, now: Date): Promise<string | null> {
  const { data, error } = await dbAdmin().from("users").select("email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at").eq("id", userId).limit(1);
  if (error !== null) throw new Error(`customerAddress: ${error.message}`);
  const user = data[0];
  return !user || user.deleted_at || hasEnded(user, now) ? null : user.email;
}
