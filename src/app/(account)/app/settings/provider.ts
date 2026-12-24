// BUILD §4.7 — the one read Settings makes.
//
// The typed seam WO-179 calls `readSettings`. The screen calls it and
// nothing else: it resolves the signed-in account and assembles the model.
//
// **Where the facts come from** (#228): `./store`, which reads every one of
// them for the account that owns it.
//
// **No fallback, on any read.** Two facts have a stated degraded arm because
// REQ-097 c5/c6 design one for them (billing) and because an unreadable
// registry is not an empty one (destinations); the rest propagate.
// `./store`'s header carries the reasoning.
//
// `React.cache` is what makes it one read per request even though the
// screen and any panel that later asks for itself would each ask. It is the
// same shape `_shell/provider.ts` uses, deliberately.
//
// **`portalLink` is not called here.** A portal session is short-lived, and
// one minted on every render of Settings would be a vendor round trip per
// page view and an address that had expired by the time anybody pressed it.
// The card's controls take the customer to it through the action seam
// (`actions.ts`), which mints one at the press. `surfaceHref` on the model
// is the fallback destination for a render with no action available.
//
// WO-179 step 2: no measurement, no vendor call and no model call happens
// here or downstream of here for the site's own facts. `listDestinations`
// reads the stored check; the maintenance tick makes it.
import type { LinkMap } from "@/lib/known-content/link-map";
import type { MonthGot } from "@/lib/account/billing";
import { cache } from "react";
import { accountCardOf, assembleSettings, billingSummaryOf, type AccountCardView, type SettingsModel } from "./model";
import type { BillingSummary } from "./billing";
import { isDemoAccount, requireLeavingAccount, requireSetUpAccount } from "../_session/account";
import { readPublishedFor } from "../_overview/content-provider";
import { contentOf } from "@/lib/measure/published";
import { recorded } from "@/lib/ops/events";
import { now as clock } from "@/lib/config/now";

export const readSettings = cache(async function readSettings(): Promise<SettingsModel> {
  // The session first, and §4.3's refusal where there is none.
  const account = await requireSetUpAccount();
  const { readLiveSettingsFacts } = await import("./store");
  return assembleSettings(await readLiveSettingsFacts(account));
});

/** The billing card alone: cancelling and fixing a card never wait on another settings read. Back from a paid
 *  restart, a subscription already paid on the account's own customer is applied first, so the card reads Active. */
export const readBillingSummary = cache(async function readBillingSummary(restarted = false): Promise<BillingSummary> {
  const account = await requireLeavingAccount();
  if (isDemoAccount(account)) throw new Error("the live demo holds no billing");
  if (restarted) await import("@/lib/account/billing").then(({ applyPaidRestart }) => applyPaidRestart(account.userId)).catch(() => undefined);
  const { readBilling } = await import("./store");
  return billingSummaryOf(await readBilling(account.userId), account.timeZone, new Date());
});

/** Whether deleting leaves a free report of the website public, which the dialog says before it runs. */
export async function readFreeReport(): Promise<boolean> {
  const [{ siteId }, { lifecycleStore }] = await Promise.all([requireLeavingAccount(), import("@/lib/account/lifecycle/store")]);
  return lifecycleStore().freeReportStays(siteId);
}

/** Pages Live's own count. A count that could not be taken throws: it is never 0. */
async function livePages(siteId: string): Promise<number> {
  const live = contentOf(await readPublishedFor(siteId));
  if (live === null) throw new Error("settings: could not count the live pages");
  return live.pages.length;
}

/** The account card and the live page count alone: the account tab draws nothing else of `readSettings`. */
export const readAccountCard = cache(async function readAccountCard(): Promise<{ account: AccountCardView; pages: number }> {
  const account = await requireLeavingAccount();
  if (isDemoAccount(account)) throw new Error("the live demo holds no account card");
  const { readAccountFacts } = await import("./store");
  const [card, pages] = await Promise.all([readAccountFacts(account.userId), recorded(livePages(account.siteId), "pages", account.siteId)]);
  return { account: accountCardOf(card, account.timeZone), pages };
});

/** The Market card's rival leaders. */
export const readMarketLeaders = cache(async function readMarketLeaders(): Promise<readonly string[]> {
  const account = await requireSetUpAccount();
  return import("./store").then((m) => m.readMarketLeaders(account));
});

/**
 * The site link map (SPEC §7, 2026-10-10, issue 1391): which of the
 * customer's pages their live articles link, and which articles stand
 * alone.
 */
export const readLinkMap = cache(async function readLinkMap(): Promise<LinkMap> {
  const account = await requireSetUpAccount();
  const { siteLinkMap } = await import("@/lib/known-content/link-map");
  return siteLinkMap(account.siteId);
});

/** Billing's "What you got this month" (SPEC §4, E3). `got` is `null` where the month could not be
 *  read, so the card says so and the subscription card beside it still draws. */
export const readMonthGot = cache(async function readMonthGot(): Promise<{ got: MonthGot | null; timeZone: string }> {
  const account = await requireSetUpAccount();
  const { monthEnding, monthGot } = await import("@/lib/account/billing");
  // The demo has no paid period of its own, so its month ends now.
  const got = isDemoAccount(account) ? monthEnding(account.siteId, clock()) : monthGot(account.userId, account.siteId);
  return { got: await got, timeZone: account.timeZone };
});
