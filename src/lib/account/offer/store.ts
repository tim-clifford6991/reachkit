// src/lib/account/offer/store.ts — the founder places' rows.
// The `offer_spots` table comment still says "first-50 … freed_at on a full refund"; that is stale: nothing writes `freed_at`.
import { dbAdmin } from "@/lib/db";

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
export const offerStore = (): OfferStore => (store ??= supabaseOfferStore());
