// SPEC §5 *Google Search Console*: the two presses, from setup and from Settings. The account is the session's, never a value
// the browser sent, and the engine is imported at the call, since client components import this module.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import type { ConnectPlace } from "@/lib/google/connection";

async function asking(): Promise<{ siteId: string; email: string }> {
  const { currentAccount } = await import("@/lib/account/identity");
  const account = await currentAccount();
  if (account?.site == null || account.site.user_id !== account.userId) redirect(SIGNIN_PATH);
  return { siteId: account.site.id, email: account.email };
}

/** Google's own address to go to, or `null` where the press could not be kept. */
export async function connectGoogle(from: ConnectPlace): Promise<string | null> {
  const { siteId, email } = await asking();
  const { openFor, startConnect } = await import("@/lib/google/connection");
  return openFor(email) ? startConnect({ siteId, from: from === "setup" ? "setup" : "settings", now: new Date() }) : null;
}

export async function disconnectGoogle(): Promise<boolean> {
  const { siteId } = await asking();
  const gone = await (await import("@/lib/google/connection")).disconnect(siteId);
  if (gone) for (const path of ["/app/settings", "/setup/connect"]) revalidatePath(path);
  return gone;
}
