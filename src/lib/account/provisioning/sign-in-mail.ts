// src/lib/account/provisioning/sign-in-mail.ts — BUILD §13
//
// Issue the link, then send the mail that carries it — in that order, and
// never the mail without the link.
//
// §13 ends "send magic link → /setup", and it is owed within 60 seconds. Both halves are here in
// one place because the failure they guard against is sending one without the other: a `magic-link`
// mail whose action points nowhere is worse than a late mail, because the founder spends their one
// attempt on it.
//
// So: no link, no mail, and the outcome says which. The 15-minute chase
// (`chase.ts`) is what covers the gap.
import type { StripeMode } from "../stripe/client";
import { planOf } from "@/lib/account/billing";
import type { SoldName } from "@/lib/account/checkout/origin";
import { pageGoesFirst } from "@/lib/free-page/live";
import { sendEmail } from "@/lib/mail/send";
import { buildCameBack, buildMagicLink, buildPaidMagicLink, type CameBack } from "@/lib/mail/templates/magic-link";
import { SETUP_LANDING_PATH, landingOn } from "../identity/addresses";
import { issueLink } from "../identity/links";

export type SignInMailOutcome =
  | { sent: true }
  | { sent: false; because: "no_link" | "mail" };

export async function sendSignInLink(a: {
  userId: string;
  email: string;
  /** Sent to a customer whose account a new payment brought back. */
  cameBack?: CameBack;
  /** Sent by a completed payment: it says so with the founding place and the plan, and opens setup. */
  afterPayment?: { siteId: string | null; place: number | null; subscriptionId: string | null; mode: StripeMode; name?: SoldName | null };
}): Promise<SignInMailOutcome> {
  const link = await issueLink({ userId: a.userId, to: a.email, purpose: "sign_in" });
  if (!link.issued) {
    // Recorded loudly: an account is open and its owner has no way in yet.
    console.warn(JSON.stringify({ event: "sign_in_link_not_issued", reason: link.reason }));
    return tellOwnerUnsent("no_link");
  }

  const mail = a.afterPayment
    ? buildPaidMagicLink({
        href: landingOn(link.url, SETUP_LANDING_PATH),
        address: a.email,
        place: a.afterPayment.place,
        plan: await planOf(a.afterPayment.subscriptionId, a.afterPayment.mode),
        name: a.afterPayment.name ?? null,
        // The way in never waits on a line about the page.
        pageFirst: await pageGoesFirst(a.afterPayment.siteId ?? "").catch(() => false),
      })
    : a.cameBack
      ? buildCameBack({ href: link.url, address: a.email, ...a.cameBack })
      : buildMagicLink({ href: link.url, address: a.email });
  const result = await sendEmail({
    kind: "magic-link",
    to: a.email,
    subject: mail.subject,
    preheader: mail.preheader,
    ...(mail.preheaderVars === undefined ? {} : { preheaderVars: mail.preheaderVars }),
    blocks: mail.blocks,
    reason: mail.reason,
    // A request of its own, so "send it again" is a new mail even when it carries the same reused link.
    event: new Date().toISOString(),
  });
  return result.sent ? { sent: true } : tellOwnerUnsent("mail");
}

/** A sign-in path that is down is told to the owner at once; the day and cause key the mail, so it arrives once a day. */
async function tellOwnerUnsent(because: "no_link" | "mail"): Promise<SignInMailOutcome> {
  const { reportIncident } = await import("@/lib/mail/ops");
  await reportIncident({ occasion: "sign-in-unsent", cause: because });
  return { sent: false, because };
}
