// The business name this tab's fixed examples use: the crawl's stored name, read alone so the tab
// does not pay for Your business's whole read. `null` where none is stored or the read fails.
import { cache } from "react";
import { requireSetUpAccount } from "../../_session/account";
import { spare } from "../../_session/demo";

export const readBusinessName = cache(async function readBusinessName(): Promise<string | null> {
  const account = await requireSetUpAccount();
  try {
    const { readSiteProfile } = await import("@/lib/site-profile");
    return (await readSiteProfile(account.domain))?.siteName ?? null;
  } catch (error) {
    return spare(null)(error);
  }
});
