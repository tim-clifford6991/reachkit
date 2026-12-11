// src/lib/account/offer/places.ts — the founder places: the first live paid checkouts started before the Founding 20 Launch ends hold one each, never freed.
// The `offer_spots` table comment still says "first-50 … freed_at on a full refund"; that is stale: nothing writes `freed_at`.
import { FOUNDING_ENDS_AT, OFFER_PLACES } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { dbAdmin } from "@/lib/db";
import { CACHE_CEILING_S } from "@/lib/scan/report-cache";

export interface OfferStore {
  /** The places held now, or `null` where the table could not be read. */
  heldPlaces(): Promise<{ place: number; takenAt: Date }[] | null>;
  /** `taken`, or which unique key refused it, or `failed`. */
  insert(row: { place: number; user_id: string; subscription_id: string }): Promise<"taken" | "place" | "subscription" | "failed">;
  /** The account's earliest place, or `null` without one; throws where the table could not be read. */
  heldBy(userId: string): Promise<{ place: number; takenAt: Date } | null>;
}

const places = () => dbAdmin().from("offer_spots");

function supabaseOfferStore(): OfferStore {
  return {
    async heldPlaces() {
      const { data, error } = await places().select("place, taken_at").is("freed_at", null);
      return error === null ? (data ?? []).map((row) => ({ place: row.place, takenAt: new Date(row.taken_at) })) : null;
    },
    async insert(row) {
      const { error } = await places().insert(row);
      if (error === null) return "taken";
      if (error.code !== "23505") return "failed";
      return error.message.includes("offer_spots_place_held_key") ? "place" : "subscription";
    },
    async heldBy(userId) {
      const { data, error } = await places().select("place, taken_at").eq("user_id", userId).is("freed_at", null).order("taken_at").limit(1).maybeSingle();
      if (error !== null) throw new Error(error.message);
      return data === null ? null : { place: data.place, takenAt: new Date(data.taken_at) };
    },
  };
}

let store: OfferStore | null = null;
const offerStore = (): OfferStore => (store ??= supabaseOfferStore());

/** Swaps the store. The suites' one door in; `null` restores the real one. */
export function setOfferStore(next: OfferStore | null): void {
  store = next;
}

/** The place this checkout took, or why it took none. */
export type PlaceOutcome = number | "held" | "excluded" | "full" | "ended" | "failed";

/** The lowest free place for this checkout, judged at when the checkout opened. Never throws: provisioning goes on whatever this returns. */
export async function takePlace(a: { userId: string; subscriptionId: string | null; email: string; livemode: boolean; at: Date }): Promise<PlaceOutcome> {
  const owner = env.OWNER_EMAILS.some((address) => address.toLowerCase() === a.email.toLowerCase());
  if (!a.livemode || owner || a.subscriptionId === null) return "excluded";
  if (a.at.getTime() >= Date.parse(FOUNDING_ENDS_AT)) return "ended";
  try {
    // One place per business, even when a cancel and restart brings a new subscription.
    if ((await offerStore().heldBy(a.userId)) !== null) return "held";
    // A place another checkout took between the read and the insert is read again.
    for (let attempt = 0; attempt < OFFER_PLACES; attempt++) {
      const held = await offerStore().heldPlaces();
      if (held === null) return "failed";
      const place = Array.from({ length: OFFER_PLACES }, (_, i) => i + 1).find((p) => !held.some((row) => row.place === p));
      if (place === undefined) return "full";
      const inserted = await offerStore().insert({ place, user_id: a.userId, subscription_id: a.subscriptionId });
      if (inserted === "taken") return place;
      if (inserted === "subscription") return "held";
      if (inserted === "failed") return "failed";
    }
    return "failed";
  } catch {
    return "failed";
  }
}

/** How long the CDN may keep the count (owner, 2026-12-10): a buyer who started within this of the last place going may have seen one left. */
export const COUNT_KEPT_S = CACHE_CEILING_S;

/** The account's founder place, or whether a launch-priced buyer (`startedAt`) started inside the count's cache after the last one went;
 *  `null` where it could not be read, so neither line is drawn. */
export async function founderPlaceOf(userId: string, startedAt: Date | null): Promise<{ place: { place: number; takenAt: Date } | null; late: boolean } | null> {
  try {
    const held = await offerStore().heldBy(userId);
    if (held !== null || startedAt === null) return { place: held, late: false };
    const all = await offerStore().heldPlaces();
    if (all === null) return null;
    if (all.length < OFFER_PLACES) return { place: null, late: false };
    const last = Math.max(...all.map((row) => row.takenAt.getTime()));
    return { place: null, late: startedAt.getTime() <= last + COUNT_KEPT_S * 1000 };
  } catch {
    return null;
  }
}

/** The count every page reads; `null` where the table could not be read, never `left: 0`. */
export async function placesTaken(): Promise<{ taken: number; left: number; of: number } | null> {
  const held = await offerStore().heldPlaces().catch(() => null);
  if (held === null) return null;
  return { taken: held.length, left: Math.max(0, OFFER_PLACES - held.length), of: OFFER_PLACES };
}
