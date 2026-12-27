// The free first page's one switch: until `FREE_PAGE.open`, every screen and press of the flow answers the owner alone.
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { FREE_PAGE } from "@/lib/config/constants";

/** Asked again by every screen and every press: an action is an address of its own, open to any request. */
export async function flowOnly(): Promise<void> {
  if (FREE_PAGE.open) return;
  const session = await currentSession();
  if (session === null || !(await isOwner(session.userId))) notFound();
}
