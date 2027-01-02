// SPEC §3 — the presses between starting a website and its checkout. Each one answers on the screen it came from, or moves on.
"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { now } from "@/lib/config/now";
import { OWN_FACTS } from "@/lib/config/constants";
import { takeLimits } from "@/lib/limits";
import { localeFromKey } from "@/lib/locale/locales";
import { namesNoPlace } from "@/lib/locale/place";
import { ADDRESS_FORM, normaliseAddress } from "@/lib/mail/leads/suppress";
import { networkKeyOf } from "@/lib/scan/admission";
import { SearchesUsed, checkTyped, mailStart, openStart, payFor, startPath, type Checked, type NameChoice, type Went } from "@/lib/site-start";
import { startsOpen } from "@/lib/site-start/switch";

export type StartRefusal = "email" | "name" | "locale" | "place" | "limit" | "saved";

const warn = (event: string, error: unknown): void => console.warn(JSON.stringify({ event, detail: String(error) }));

export async function startWebsite(form: FormData): Promise<StartRefusal> {
  const said = (field: string): string | null => {
    const value = form.get(field);
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : null;
  };
  const email = normaliseAddress((said("email") ?? "").slice(0, 320)), business = (said("name") ?? "").slice(0, OWN_FACTS.NAME_CHARS);
  const locale = localeFromKey(said("locale") ?? undefined), place = said("place");
  if (!ADDRESS_FORM.test(email)) return "email";
  if (business === "") return "name";
  if (locale === null) return "locale";
  if (namesNoPlace(place ?? "")) return "place";
  if (!(await takeLimits("site_start", { network: networkKeyOf(await headers()) }))) return "limit";
  let id: string | null;
  try {
    id = (await startsOpen()) ? await openStart({ email, business, locale, place }) : null;
  } catch (error) {
    warn("site_start_failed", error);
    return "saved";
  }
  // Closed since this screen was opened.
  if (id === null) redirect("/website-setup");
  const start = { id, email };
  // After the answer, so how long the mail takes says nothing of whether the address has an account.
  after(() => mailStart(start).catch((error: unknown) => warn("site_start_mail_failed", error)));
  redirect(startPath(id));
}

export async function checkName(id: string, typed: string): Promise<Checked | "limit" | "busy" | "unread"> {
  if (typeof id !== "string" || typeof typed !== "string") return "letters";
  if (!(await takeLimits("name_search", { network: networkKeyOf(await headers()) }))) return "limit";
  try {
    return await checkTyped(id, typed.slice(0, 200), now());
  } catch (error) {
    if (error instanceof SearchesUsed) return "busy";
    warn("name_search_failed", error);
    return "unread";
  }
}

export async function continueToPayment(id: string, shown: NameChoice, pagesCents: number): Promise<Went | { readonly no: "limit" }> {
  if (typeof shown?.name !== "string" || !Number.isFinite(shown.first) || !Number.isFinite(shown.later) || !Number.isFinite(pagesCents)) return { no: "none" };
  if (!(await takeLimits("checkout", { network: networkKeyOf(await headers()) }))) return { no: "limit" };
  try {
    return await payFor({ id, shown, pagesCents }, now());
  } catch (error) {
    warn("site_checkout_failed", error);
    return { no: "checkout" };
  }
}
