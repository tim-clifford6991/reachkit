// SPEC §4 (2026-09-20, #908) — the one read the Rivals tab makes of its
// own.
//
// The typed seam behind which this screen's counting cards and its table
// sit, built exactly like `search-provider.ts` and `answers-provider.ts`
// and for the same two reasons: the session decides which account, and no
// module fetches for itself.
//
// `rivals-store.ts` is imported **at the call**, never at the top: it
// resolves `@/lib/db`, which parses the deployment's own bindings at module
// load.
import { cache } from "react";
import { requireSetUpAccount } from "../_session/account";
import { assembleRivals, type RivalsModel } from "./rivals-model";

export const readRivals = cache(async function readRivals(): Promise<RivalsModel> {
  const account = await requireSetUpAccount();
  const { readRivalFacts } = await import("./rivals-store");
  const { now } = await import("@/lib/config/now");
  const at = now();
  return assembleRivals(
    await readRivalFacts(
      { siteId: account.siteId, timeZone: account.timeZone, domain: account.domain },
      at
    )
  );
});
