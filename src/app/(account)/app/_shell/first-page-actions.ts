// The x on the first page's completed steps: closed for the site, so on every device.
"use server";

import { revalidatePath } from "next/cache";
import { requireSetUpAccount } from "../_session/account";

export async function closeFirstPageSteps(): Promise<boolean> {
  const { siteId } = await requireSetUpAccount("write");
  try {
    await (await import("@/lib/scan/deep/progress")).closeSteps(siteId);
  } catch {
    return false;
  }
  revalidatePath("/app");
  return true;
}
