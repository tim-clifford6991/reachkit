// The business's name as the app shows it: the one it gave itself, else the crawl's stored name, read alone so a
// screen does not pay for the whole business read. `null` where none is stored or the read fails.
import { cache } from "react";
import { requireSetUpAccount } from "../../_session/account";
import { spare } from "../../_session/demo";

export const readBusinessName = cache(async function readBusinessName(): Promise<string | null> {
  const account = await requireSetUpAccount();
  try {
    const [{ readSiteProfile }, { readBusinessEdits }] = await Promise.all([import("@/lib/site-profile"), import("@/lib/site-profile/business/edits")]);
    const [profile, edits] = await Promise.all([readSiteProfile(account.domain), readBusinessEdits(account.siteId)]);
    // A homepage we keep shows only what the business saved, so here too an emptied name is gone.
    return edits.own.name ?? (account.homepage !== undefined ? null : profile?.siteName) ?? null;
  } catch (error) {
    return spare(null)(error);
  }
});
