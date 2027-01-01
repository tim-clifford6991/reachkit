// DESIGN *Your Business*: what a connected Google Business Profile adds to a card. It only suggests: nothing here is stored, and a
// fact counts once the customer saves it. The cards never wait for it, so each read is handed on while still being asked.
import { cache } from "react";
import { OWN_FACTS } from "@/lib/config/constants";
import type { ProfileFacts } from "@/lib/vendors/gbp";
import { same } from "@/lib/site-profile/knowledge/own";
import { appAccount, isDemoAccount } from "../_session/account";

type Read = ProfileFacts | "unread" | null;

/** The profile as Google gives it now, once a request; `null` where there is none to read. Never throws. */
export const readGoogleProfile = cache(async function readGoogleProfile(): Promise<Read> {
  try {
    const asked = await appAccount();
    if (!asked.ok || isDemoAccount(asked.account)) return null;
    return await (await import("@/lib/google/profile")).readProfile({ siteId: asked.account.siteId, now: new Date() });
  } catch {
    return null;
  }
});

/** Two writings of the same hours: a site's may open with its name, and stand on one line with zeros before the hour. */
const hoursKey = (text: string): string =>
  text.split(/[;\n]/).map((line) => line.replace(/^.*?: (?=\D)/, "").replace(/\b0(?=\d:)/g, "").trim()).filter((line) => line !== "").sort().join("\n");
const digits = (text: string): string => text.replace(/\D/g, "");

export type ReachField = "phone" | "address" | "area" | "hours";
export interface ReachAdds {
  /** What the profile says, for each field where that is not what stands there. */
  says: Partial<Record<ReachField, string>>;
  /** Whether any of them is a fact the customer has not given themselves. */
  more: boolean;
  unread: boolean;
}

/** What the profile adds to *How to Reach You*. Phone and address are on a page only with a homepage we keep, so only there. */
export async function reachAdds(held: Record<ReachField, string>, given: Record<ReachField, boolean>, home: boolean): Promise<ReachAdds> {
  const read = await readGoogleProfile();
  if (read === null || read === "unread") return { says: {}, more: false, unread: read === "unread" };
  const key: Record<ReachField, (text: string) => string> = { phone: digits, address: (text) => text.toLocaleLowerCase(), area: (text) => text.toLocaleLowerCase(), hours: hoursKey };
  const asked: readonly ReachField[] = home ? ["phone", "address", "area", "hours"] : ["area", "hours"];
  const fields = asked.filter((field) => read[field] !== "" && key[field](read[field]) !== key[field](held[field]));
  return { says: Object.fromEntries(fields.map((field) => [field, read[field]])), more: fields.some((field) => !given[field]), unread: false };
}

/** The services the profile names that are not among the lines, and that the customer has not taken out. */
export async function offerAdds(siteId: string, lines: readonly { name: string }[]): Promise<readonly string[]> {
  const read = await readGoogleProfile();
  if (read === null || read === "unread") return [];
  const fresh = read.services.filter((name) => !lines.some((line) => same(line.name, name)));
  if (fresh.length === 0) return [];
  const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
  const edits = await readBusinessEdits(siteId).catch(() => null);
  return edits === null ? [] : fresh.filter((name) => !(edits.removed.products ?? []).some((gone) => same(gone, name))).slice(0, OWN_FACTS.OFFERS);
}
