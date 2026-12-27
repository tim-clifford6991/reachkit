// Which leads get no selling mail, asked by the notes, the checkout mail and the deadline mails alike.
import { isOwnerEmail } from "@/lib/account/owner";
import { FREE_PAGE } from "@/lib/config/constants";
import { siteHolds } from "@/lib/scan/removal";
import { leadStore, type LeadRow } from "./store";

/** With the free page's switch off its leads still get their page and its mail, but nothing that sells; the owner's own do. */
export const isPaused = (lead: Pick<LeadRow, "email" | "flow">): boolean => lead.flow === true && !FREE_PAGE.open && !isOwnerEmail(lead.email);

/** Taken down, or a free page's website that a customer holds by now, whichever address paid. `null` where it could not be read. */
export async function isOver(lead: Pick<LeadRow, "domain" | "flow">): Promise<boolean | null> {
  const taken = await leadStore().isRemoved(lead.domain);
  if (!taken.ok) return null;
  return taken.removed || (lead.flow === true && (await siteHolds(lead.domain).catch(() => null)));
}
