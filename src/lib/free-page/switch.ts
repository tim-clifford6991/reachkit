// The free first page's one switch: until `FREE_PAGE.open`, every screen and press that leads to a new page answers the owner alone.
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { isRunningTest } from "@/lib/test-customer/running";
import { flowOpen } from "./turn";

/** The owner's walk, while it is closed. */
export async function flowAllowed(website?: string): Promise<boolean> {
  if (flowOpen() || (await isRunningTest(website))) return true;
  const session = await currentSession();
  return session !== null && (await isOwner(session.userId));
}

/** Asked by every screen and press that leads to a new page: an action is an address of its own, open to any request. */
export async function flowOnly(website?: string): Promise<void> {
  if (!(await flowAllowed(website))) notFound();
}
