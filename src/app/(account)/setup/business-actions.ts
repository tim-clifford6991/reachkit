// SPEC §5 — setup's first screen for a business with no website: its kind and what its homepage cannot stand without.
"use server";

import { redirect } from "next/navigation";
import { KNOWLEDGE_BASE, OWN_FACTS } from "@/lib/config/constants";
import { localeFromKey } from "@/lib/locale/locales";
import { namesNoPlace } from "@/lib/locale/place";
import { HOMEPAGE_KINDS } from "@/lib/market/homepage";
import { paidStart } from "@/lib/site-start";
import { OWNER_PATH, SETUP_PATH } from "./gate";

export type BusinessRefusal = "name" | "kind" | "locale" | "place" | "offers" | "reach" | "no_access" | "not_saved";

/** Takes the customer on to who owns the name, or says what is missing. The site is the session's own, and so is what they gave before paying: neither is the form's. */
export async function saveBusinessSetupAction(form: FormData): Promise<BusinessRefusal> {
  const { currentAccount } = await import("@/lib/account/identity");
  const account = await currentAccount(), site = account?.site;
  if (account === null || site == null) redirect("/signin");
  const [{ commitHomepage, progressOf }, { hasActiveAccess }, { homepageOf }] = await Promise.all([import("./_setup/store"), import("@/lib/account/billing"), import("@/lib/market/homepage")]);
  if (homepageOf(site) === null) redirect(SETUP_PATH);
  if (progressOf(site).complete) redirect(OWNER_PATH);

  const said = (field: string): string | null => {
    const value = form.get(field);
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : null;
  };
  const start = await paidStart(account.userId).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "site_start_unread", siteId: site.id, detail: String(error) }));
    return "unread" as const;
  });
  if (start === "unread") return "not_saved";
  const name = start?.business ?? (said("name") ?? "").slice(0, OWN_FACTS.NAME_CHARS), kind = HOMEPAGE_KINDS.find((each) => each === said("kind"));
  const locale = start?.locale ?? localeFromKey(said("locale") ?? undefined), place = start === null ? said("place") : start.place;
  const offers = form.getAll("offer").flatMap((each) => (typeof each === "string" && each.trim() !== "" ? [each.replace(/\s+/g, " ").trim().slice(0, OWN_FACTS.LINE_CHARS)] : [])).slice(0, OWN_FACTS.OFFERS);
  const phone = (said("phone") ?? "").slice(0, OWN_FACTS.PHONE_CHARS), address = (said("address") ?? "").slice(0, OWN_FACTS.LINE_CHARS);
  const typedHours = form.get("hours"), hours = typeof typedHours === "string" ? typedHours.slice(0, KNOWLEDGE_BASE.ANSWER_CHARS) : "";
  if (name === "") return "name";
  if (kind === undefined) return "kind";
  if (locale === null) return "locale";
  if (start === null && namesNoPlace(place ?? "")) return "place";
  if (offers.length === 0) return "offers";
  if (phone === "" && address === "") return "reach";
  try {
    if (!(await hasActiveAccess(site.id))) return "no_access";
    await commitHomepage(site.id, { name, kind, locale, place, offers, phone, address, hours, timezone: said("timezone") });
  } catch (error) {
    console.warn(JSON.stringify({ event: "homepage_setup_failed", siteId: site.id, detail: String(error) }));
    return "not_saved";
  }
  redirect(OWNER_PATH);
}
