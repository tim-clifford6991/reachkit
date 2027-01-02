// SPEC §3 — the press that lets a paid name be bought: its owner's details, and their OK to the registrar's terms.
"use server";

import { redirect } from "next/navigation";
import { now } from "@/lib/config/now";
import { registrantOf, type OwnerField } from "@/lib/site-start/registrant";
import { OWNER_PATH, SETUP_PATH } from "../gate";

export type OwnerRefusal = { readonly fields: readonly OwnerField[] } | "signed-out" | "no-access" | "could-not-ask";

/** Opens this screen again on how far the name is, or says what is wrong. Whose name it is comes from the session, never the form. */
export async function saveOwnerAction(form: FormData): Promise<OwnerRefusal> {
  const { currentAccount } = await import("@/lib/account/identity");
  const account = await currentAccount().catch(() => "unread" as const);
  if (account === "unread") return "could-not-ask";
  if (account === null || account.site === null) return "signed-out";
  const [{ progressOf }, { hasActiveAccess, ownerSaved }] = await Promise.all([import("../_setup/store"), import("@/lib/account/billing")]);
  if (!progressOf(account.site).complete) redirect(SETUP_PATH);
  const read = registrantOf((field) => {
    const value = form.get(field);
    return typeof value === "string" ? value : "";
  }, account.email);
  if ("refused" in read) return { fields: read.refused };
  try {
    if (!(await hasActiveAccess(account.site.id))) return "no-access";
    await ownerSaved(account.userId, read.registrant, now());
  } catch (error) {
    // Its class alone: what was typed is a person's address.
    console.warn(JSON.stringify({ event: "name_owner_not_saved", siteId: account.site.id, error: error instanceof Error ? error.name : "unknown" }));
    return "could-not-ask";
  }
  redirect(OWNER_PATH);
}
