// SPEC §5 — setup's one screen for a business with no website: its name, its kind and where its buyers are.
"use server";

import { redirect } from "next/navigation";
import { OWN_FACTS } from "@/lib/config/constants";
import { localeFromKey } from "@/lib/locale/locales";
import { namesNoPlace } from "@/lib/locale/place";
import { HOMEPAGE_KINDS } from "@/lib/market/homepage";
import { BUSINESS_PATH, SETUP_PATH } from "./gate";

export type BusinessRefusal = "name" | "kind" | "locale" | "place" | "no_access" | "not_saved";

/** Takes the customer on to Your Business, or says what is missing. The site is the session's own, never the form's. */
export async function saveBusinessSetupAction(form: FormData): Promise<BusinessRefusal> {
  const { currentAccount } = await import("@/lib/account/identity");
  const site = (await currentAccount())?.site;
  if (site == null) redirect("/signin");
  const [{ commitHomepage, progressOf }, { hasActiveAccess }, { homepageOf }] = await Promise.all([import("./_setup/store"), import("@/lib/account/billing"), import("@/lib/market/homepage")]);
  if (homepageOf(site) === null) redirect(SETUP_PATH);
  if (progressOf(site).complete) redirect(BUSINESS_PATH);

  const said = (field: string): string | null => {
    const value = form.get(field);
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : null;
  };
  const name = (said("name") ?? "").slice(0, OWN_FACTS.NAME_CHARS), kind = HOMEPAGE_KINDS.find((each) => each === said("kind"));
  const locale = localeFromKey(said("locale") ?? undefined), place = said("place");
  if (name === "") return "name";
  if (kind === undefined) return "kind";
  if (locale === null) return "locale";
  if (namesNoPlace(place ?? "")) return "place";
  try {
    if (!(await hasActiveAccess(site.id))) return "no_access";
    await commitHomepage(site.id, { name, kind, locale, place, timezone: said("timezone") });
  } catch (error) {
    console.warn(JSON.stringify({ event: "homepage_setup_failed", siteId: site.id, detail: String(error) }));
    return "not_saved";
  }
  redirect(BUSINESS_PATH);
}
