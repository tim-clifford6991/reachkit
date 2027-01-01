// Which leads get no more mail, asked by the notes, the checkout mail and the deadline mails alike.
import { siteHolds } from "@/lib/scan/removal";
import { leadStore, type LeadRow } from "./store";

/** Taken down, or a free page's website that a customer holds by now, whichever address paid. `null` where it could not be read. */
export async function isOver(lead: Pick<LeadRow, "domain" | "flow">): Promise<boolean | null> {
  const taken = await leadStore().isRemoved(lead.domain);
  if (!taken.ok) return null;
  return taken.removed || (lead.flow === true && (await siteHolds(lead.domain).catch(() => null)));
}
