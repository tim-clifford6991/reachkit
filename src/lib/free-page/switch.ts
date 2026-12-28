// The free first page's one switch: until `FREE_PAGE.open`, the forms that start the flow answer the owner and the test customer
// alone. A page asked for while it was open is still written, mailed and read at its link; no more selling mail goes (`mail/leads/passed.ts`).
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

/** Asked by both forms, on the screen and at the press: an action is an address of its own, open to any request. */
export async function flowOnly(website?: string): Promise<void> {
  if (!(await flowAllowed(website))) notFound();
}
