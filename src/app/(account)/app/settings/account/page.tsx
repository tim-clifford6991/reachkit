// `docs/SPEC.md §4 Settings has three tabs`: Settings › Account, at `/app/settings/account`, plate F3: billing and
// the month it paid for on the left from `lg`, the account and the danger zone on the right. Every card is its own
// boundary, so billing's Stripe read holds back no other card and no other read holds back cancelling.
import type React from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { copy } from "@/lib/presentation/copy";
import { readAccountCard, readBillingSummary, readFreeReport, readMonthGot } from "../provider";
import { ANCHORED, SETTINGS_ANCHOR } from "../tabs";
import { CARD_COLUMN, CARD_GRID } from "../frame";
import { recorded } from "@/lib/ops/events";
import { RESTARTED_QUERY_KEY } from "@/lib/account/identity/addresses";
import { inDemo, unfinishedAccount } from "../../_session/account";
import { Part } from "../../_shell/Part";
import { partWords } from "../../_shell/words";
import { readBlog, readInFlight } from "../../_shell/provider";
import { CardSkeleton, PanelCardSkeleton } from "../../_shell/skeletons";
import { nextPageOf } from "../next-page";
import { AccountPanel } from "../panels/AccountPanel";
import { BillingPanel } from "../panels/BillingPanel";
import { DangerZone } from "../panels/DangerZone";
import { MonthPanel } from "../panels/MonthPanel";
import { accountWords, billingWords, dangerWords } from "../words";
import { spare } from "../../_session/demo";

export const metadata: Metadata = { title: copy("meta.app.settings.account.title") };

// The active card as measured (509 px at 390, 398 at 768, 414 at 1280 in two columns), so nothing below it moves;
// inline because the main stylesheet is at its 250 kB cap and three new height utilities tip it over.
const BILLING_HEIGHT = { height: "max(398px, calc(509px - (100vw - 390px) * 0.294), min(414px, calc((100vw - 1023px) * 1000)))" };

type Query = Promise<Record<string, string | string[] | undefined>>;

export default async function SettingsAccountTab(p: { searchParams: Query }): Promise<React.JSX.Element> {
  // Before setup is finished there is no website: no month, no blog and no pages to pause or take down.
  const site = (await unfinishedAccount()) === null;
  const month = (
    <Part testId="settings-month-failed" words={partWords()}>
      <Suspense fallback={<CardSkeleton testId="billing-month-skeleton" rows={2} />}>
        <Month />
      </Suspense>
    </Part>
  );
  // The demo holds no billing or account of its own, so only the month is drawn and nothing else is read.
  if (inDemo()) {
    return (
      <div className={CARD_GRID} data-testid="settings-tab-panel-account">
        <div className={CARD_COLUMN}>{month}</div>
      </div>
    );
  }
  return (
    <div className={CARD_GRID} data-testid="settings-tab-panel-account">
      <div id={SETTINGS_ANCHOR.billing} className={ANCHORED}>
        <div className={CARD_COLUMN}>
          <Part testId="settings-billing-failed" words={partWords()}>
            <Suspense fallback={<PanelCardSkeleton testId="billing-skeleton" className="card w-full" style={BILLING_HEIGHT} />}>
              <Billing query={p.searchParams} />
            </Suspense>
          </Part>
          {site ? month : null}
        </div>
      </div>
      <div className={CARD_COLUMN}>
        <Part testId="settings-account-failed" words={partWords()}>
          <Suspense fallback={<CardSkeleton testId="settings-account-skeleton" />}>
            <Account site={site} />
          </Suspense>
        </Part>
        <Part testId="settings-danger-failed" words={partWords()}>
          <Suspense fallback={<CardSkeleton testId="settings-danger-skeleton" />}>
            <Danger site={site} />
          </Suspense>
        </Part>
      </div>
    </div>
  );
}

async function Billing(p: { query: Query }): Promise<React.JSX.Element> {
  const restarted = (await p.query)[RESTARTED_QUERY_KEY] !== undefined;
  // Awaited whole before the card draws, so a past-due alert never lands after an 'Active' badge.
  const billing = await readBillingSummary(restarted);
  return <BillingPanel billing={billing} restarted={restarted} words={billingWords()} />;
}

async function Month(): Promise<React.JSX.Element> {
  const [month, shell] = await Promise.all([recorded(readMonthGot(), "month"), recorded(readInFlight(), "shell")]);
  return (
    <MonthPanel
      got={month.got}
      context={{
        timeZone: month.timeZone,
        // `live` does not depend on the stop window, so no settings read is needed.
        first: nextPageOf(shell, 0).live,
      }}
    />
  );
}

async function Danger(p: { site: boolean }): Promise<React.JSX.Element> {
  return <DangerZone words={dangerWords()} site={p.site} freeReport={await readFreeReport()} />;
}

async function Account(p: { site: boolean }): Promise<React.JSX.Element> {
  // The shortcuts need the blog address; without it the card still stands, with Help and no blog link.
  const [card, blog] = await Promise.all([recorded(readAccountCard(), "account"), p.site ? recorded(readBlog(), "shell").catch(spare(null)) : null]);
  return <AccountPanel account={card.account} pages={card.pages} blog={blog} words={accountWords()} />;
}
