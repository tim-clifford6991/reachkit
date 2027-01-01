// SPEC §3 — the checkout we open for a business with no website, agreed on a call: the pages plan and the site on one subscription.
// It answers the address of Stripe's page for that customer; the account is opened by the payment, like any other.
import { z } from "zod";
import { createCheckoutSession } from "@/lib/account/checkout/session";
import { accountStore } from "@/lib/account/store";
import { env } from "@/lib/config/env";
import { readHomepage } from "@/lib/market/homepage-store";
import type { Answer } from "./trigger";

export const SiteCheckoutBody = z.strictObject({ kind: z.literal("checkout"), email: z.email() });

const refused = (error: string, status = 409): Answer => ({ status, body: { kind: "checkout", error } });

export async function siteCheckout({ email }: z.infer<typeof SiteCheckoutBody>): Promise<Answer> {
  const found = await accountStore().accountByEmail(email);
  if (!found.ok) return refused("unavailable", 503);
  if (found.account !== null) {
    // A payment on a deleted account, or beside a running plan, would be cancelled as soon as it was made, so neither is opened.
    const { billingStore, hasEnded } = await import("@/lib/account/billing");
    const held = await billingStore().account(found.account.id);
    if (!held.ok || held.account === null) return refused("unavailable", 503);
    if (held.account.deleted_at !== null) return refused("deleted");
    if (!hasEnded(held.account, new Date())) return refused("already_paying");
    const site = await accountStore().siteForAccount(found.account.id);
    if (!site.ok) return refused("unavailable", 503);
    if (site.siteId !== null && site.domain !== null && (await readHomepage(site.siteId)) === null) return refused("has_website");
  }
  const opened = await createCheckoutSession({ origin: { kind: "site", email }, returnTo: env.NEXT_PUBLIC_APP_URL });
  return opened.ok ? { status: 200, body: { kind: "checkout", url: opened.url } } : refused("vendor", 502);
}
