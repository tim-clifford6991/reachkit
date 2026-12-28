"use server";

import { revalidatePath } from "next/cache";
import { requireSetUpAccount } from "../_session/account";

/** The customer's answer that the market adopted at `adoptedAt` is right. `false` where nothing was stored, a newer market included, which is then drawn. */
export async function confirmBusiness(adoptedAt: string): Promise<boolean> {
  const { siteId } = await requireSetUpAccount("write");
  try {
    const { confirmMarket } = await import("@/lib/market/infer/stored");
    return await confirmMarket(siteId, adoptedAt);
  } catch {
    return false;
  } finally {
    revalidatePath("/app");
  }
}
