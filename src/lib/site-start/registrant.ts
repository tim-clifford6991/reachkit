// SPEC §3 — who a name is registered to: what its owner typed, in the shape Vercel's contact schema takes.
// https://vercel.com/docs/rest-api/reference/endpoints/domains-registrar/buy-a-domain: every field but two is required, `state` in every country too.
import { getCountries, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/min";
import { NAME_ORDER } from "@/lib/config/constants";
import { LOCALE } from "@/lib/presentation/format";
import type { Registrant } from "@/lib/vendors/vercel/registrar";

/** In the order the screen asks them, so the first refused is the first to put right. */
const OWNER_FIELDS = ["firstName", "lastName", "companyName", "address1", "address2", "zip", "city", "state", "country", "phone"] as const;
export type OwnerField = (typeof OWNER_FIELDS)[number];
/** What an owner typed, field by field. */
export type OwnerTyped = Readonly<Partial<Record<OwnerField, string>>>;

const MAY_BE_EMPTY: ReadonlySet<OwnerField> = new Set(["companyName", "address2"]);
/** Places with a calling code of their own and no ISO code. */
const NOT_ISO: ReadonlySet<string> = new Set(["AC", "TA", "XK"]);
const COUNTRIES: readonly CountryCode[] = getCountries().filter((code) => !NOT_ISO.has(code));
/** The registry's own pattern for a phone number. */
const E164 = /^\+[1-9]\d{7,14}$/;

/** Every country an owner may live in, by name. */
export function ownerCountries(): readonly { readonly code: string; readonly name: string }[] {
  const names = new Intl.DisplayNames([LOCALE], { type: "region" });
  return COUNTRIES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, LOCALE));
}

/** The registry's details, or each field that cannot be sent. A phone is taken as people write it and read in the owner's own country. */
export function registrantOf(said: (field: OwnerField) => string, email: string): { readonly registrant: Registrant } | { readonly refused: readonly OwnerField[] } {
  const typed = new Map(OWNER_FIELDS.map((field) => [field, said(field).replace(/\s+/g, " ").trim().slice(0, NAME_ORDER.ownerChars)]));
  const country = COUNTRIES.find((code) => code === typed.get("country"));
  const phone = country === undefined ? undefined : parsePhoneNumberFromString(typed.get("phone")!, country);
  const unfit: Partial<Record<OwnerField, boolean>> = { country: country === undefined, phone: country !== undefined && (phone?.isPossible() !== true || !E164.test(phone.number)) };
  const refused = OWNER_FIELDS.filter((field) => unfit[field] ?? (typed.get(field) === "" && !MAY_BE_EMPTY.has(field)));
  if (refused.length > 0) return { refused };
  const given = Object.fromEntries([...typed].filter(([, value]) => value !== ""));
  return { registrant: { ...given, phone: phone!.number, email } as unknown as Registrant };
}
