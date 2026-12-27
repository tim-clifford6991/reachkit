// The free first page's one switch: until `FREE_PAGE.open`, the forms that start the flow answer the owner alone. A page asked for
// while it was open is still written, mailed and read at its link; no more selling mail goes (`mail/leads/passed.ts`).
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/account/identity";
import { isOwner } from "@/lib/account/owner";
import { FREE_PAGE } from "@/lib/config/constants";

/** The switch itself, for every button that leads here: read without a session, so a static page stays static. */
export const flowOpen = (): boolean => FREE_PAGE.open;

/** The owner's walk, while it is closed. */
export async function flowAllowed(): Promise<boolean> {
  if (flowOpen()) return true;
  const session = await currentSession();
  return session !== null && (await isOwner(session.userId));
}

/** Asked by both forms, on the screen and at the press: an action is an address of its own, open to any request. */
export async function flowOnly(): Promise<void> {
  if (!(await flowAllowed())) notFound();
}
