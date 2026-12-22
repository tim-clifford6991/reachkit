// Issue 1454 — what ReachKit read of the signed-in customer's business,
// for Overview's *What we read* card. One request-cached read through the
// shared reader (`src/lib/business/read.ts`), so Overview, the free report
// and Settings say the same thing.
import { cache } from "react";
import type { BusinessUnderstanding } from "@/lib/business/types";
import { requireSetUpAccount } from "../_session/account";

export const readUnderstanding = cache(async function readUnderstanding(): Promise<BusinessUnderstanding> {
  const account = await requireSetUpAccount();
  // Imported at the call: it reaches `@/lib/db`.
  const { readBusinessUnderstanding } = await import("@/lib/business/read");
  return readBusinessUnderstanding({ siteId: account.siteId, domain: account.domain });
});
