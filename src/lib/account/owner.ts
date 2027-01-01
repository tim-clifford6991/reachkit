// The owner is an account signed in at one of `OWNER_EMAILS`; an account or site that cannot be read is a customer's.
import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { env } from "@/lib/config/env";
import { dbAdmin } from "@/lib/db";

/** Whether an address is an owner's, whatever its case. */
export function isOwnerEmail(email: string): boolean {
  return env.OWNER_EMAILS.some((owner) => owner.toLowerCase() === email.toLowerCase());
}

/** The owner's first address with a plus tag the domain fixes, so a repeat finds the same account and the tag never spells
 *  the business. It lands in the owner's mailbox and carries no owner rights. */
export function ownerAlias(domain: string): string {
  const [local, host] = env.OWNER_EMAILS[0]!.split("@");
  return `${local}+test-${createHash("sha256").update(domain).digest("hex").slice(0, 8)}@${host}`;
}

/** Whether an address is one of those aliases. */
export function isOwnerAlias(email: string): boolean {
  const [local, host] = env.OWNER_EMAILS[0]!.toLowerCase().split("@");
  const [tagged, at] = email.toLowerCase().split("@");
  return at === host && tagged!.startsWith(`${local}+test-`);
}

/** Whether `userId`'s sign-in address is an owner's. */
export async function isOwner(userId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("users").select("email").eq("id", userId).limit(1);
  const email = error === null ? data?.[0]?.email : undefined;
  return email !== undefined && isOwnerEmail(email);
}

/** Anyone but the signed-in owner gets a page that is not there. */
export async function ownerOnly(): Promise<void> {
  const { currentSession } = await import("@/lib/account/identity");
  const session = await currentSession();
  if (session === null || !(await isOwner(session.userId))) notFound();
}

/** Whether the site's account is an owner's. */
export async function isOwnerSite(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("user_id, users!inner(email)").eq("id", siteId).limit(1);
  const email = error === null ? data?.[0]?.users.email : undefined;
  return email !== undefined && isOwnerEmail(email);
}
