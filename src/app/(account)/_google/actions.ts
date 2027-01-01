// SPEC §5 *Google connections*: the presses, from setup and from Settings. The account is the session's, never a value
// the browser sent, and the engine is imported at the call, since client components import this module.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import type { ConnectionKind, ConnectPlace } from "@/lib/google/connection";

async function asking(): Promise<{ siteId: string; domain: string; email: string }> {
  const { currentAccount } = await import("@/lib/account/identity");
  const account = await currentAccount();
  if (account?.site == null || account.site.user_id !== account.userId) redirect(SIGNIN_PATH);
  return { siteId: account.site.id, domain: account.site.domain ?? "", email: account.email };
}

/** The kind a press named, as one of the two there are. */
const kindOf = (kind: ConnectionKind): ConnectionKind => (kind === "business_profile" ? kind : "search_console");

function redrawn(): void {
  for (const path of ["/app/settings", "/setup/connect"]) revalidatePath(path);
}

/** Google's own address to go to, or `null` where the press could not be kept. */
export async function connectGoogle(kind: ConnectionKind, from: ConnectPlace): Promise<string | null> {
  const { siteId, email } = await asking();
  const { openFor, startConnect } = await import("@/lib/google/connection");
  return openFor(email, kindOf(kind)) ? startConnect({ siteId, kind: kindOf(kind), from: from === "setup" ? "setup" : "settings", now: new Date() }) : null;
}

/** The one property or profile we read, held against Google's own list before it is kept. */
export async function chooseGoogle(kind: ConnectionKind, id: string): Promise<boolean> {
  const { siteId, domain } = await asking();
  const kept = await (await import("@/lib/google/connection")).chooseEntry({ siteId, domain, kind: kindOf(kind), id: String(id), now: new Date() });
  if (kept) redrawn();
  return kept;
}

export async function disconnectGoogle(kind: ConnectionKind): Promise<boolean> {
  const { siteId } = await asking();
  const gone = await (await import("@/lib/google/connection")).disconnect(siteId, kindOf(kind));
  if (gone) redrawn();
  return gone;
}
