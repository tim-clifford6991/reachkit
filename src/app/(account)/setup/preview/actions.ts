// SPEC §5 — the customer's own press that puts their homepage live.
"use server";

import { redirect } from "next/navigation";
import { requireAppAccount } from "@/app/(account)/app/_session/account";
import { putLive, type HomeStand } from "@/lib/site-start/going-live";
import { APP_PATH, PREVIEW_PATH } from "../gate";

/** Opens Overview on how far it is; false where it could not be put live. Whose homepage it is comes from the session. */
export async function putLiveAction(): Promise<false> {
  const { siteId } = await requireAppAccount("write");
  let stand: HomeStand | null;
  try {
    stand = await putLive(siteId);
  } catch (error) {
    console.warn(JSON.stringify({ event: "homepage_not_put_live", siteId, detail: String(error) }));
    return false;
  }
  // Something it needs was taken out in another tab: this screen says what.
  redirect(stand?.at === "needs" ? PREVIEW_PATH : APP_PATH);
}
