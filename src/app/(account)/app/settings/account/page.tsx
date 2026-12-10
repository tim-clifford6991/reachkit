// `docs/SPEC.md §4 Settings has three tabs`: Settings › Account, at `/app/settings/account`, plate F3: billing and
// the month it paid for on the left from `lg`, the account and the danger zone on the right. Every card is its own
// boundary, so billing's Stripe read holds back no other card and no other read holds back cancelling.
import type React from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { copy } from "@/lib/presentation/copy";
import { readAccountCard, readBillingSummary, readMonthGot } from "../provider";
import { ANCHORED, SETTINGS_ANCHOR } from "../tabs";
import { CARD_COLUMN, CARD_GRID } from "../frame";
import { recorded } from "@/lib/ops/events";
import { RESTARTED_QUERY_KEY } from "@/lib/account/identity/addresses";
import { Part } from "../../_shell/Part";
import { partWords } from "../../_shell/words";
import { readBlog, readInFlight } from "../../_shell/provider";
import { CardSkeleton, PanelCardSkeleton } from "../../_shell/skeletons";
import { planToday, readWeekToGo } from "../../calendar/provider";
import { nextPageOf } from "../next-page";
import { AccountPanel } from "../panels/AccountPanel";
import { BillingPanel } from "../panels/BillingPanel";
import { DangerZone } from "../panels/DangerZone";
import { MonthPanel } from "../panels/MonthPanel";
import { accountWords, billingWords, dangerWords } from "../words";

export const metadata: Metadata = { title: copy("meta.app.settings.account.title") };

type Query = Promise<Record<string, string | string[] | undefined>>;

export default function SettingsAccountTab(p: { searchParams: Query }): React.JSX.Element {
  return (
    <div className={CARD_GRID} data-testid="settings-tab-panel-account">
      <div id={SETTINGS_ANCHOR.billing} className={ANCHORED}>
        <div className={CARD_COLUMN}>
          <Part testId="settings-billing-failed" words={partWords()}>
            {/* The active card's measured height (509, 398 and 414 px at 390, 768 and 1280), so nothing below it moves. */}
            <Suspense fallback={<PanelCardSkeleton testId="billing-skeleton" className="card h-127 w-full md:h-99 lg:h-104" />}>
              <Billing query={p.searchParams} />
            </Suspense>
          </Part>
          <Part testId="settings-month-failed" words={partWords()}>
            <Suspense fallback={<CardSkeleton testId="billing-month-skeleton" rows={3} />}>
              <Month />
            </Suspense>
          </Part>
        </div>
      </div>
      <div className={CARD_COLUMN}>
        <Part testId="settings-account-failed" words={partWords()}>
          <Suspense fallback={<CardSkeleton testId="settings-account-skeleton" />}>
            <Account />
          </Suspense>
        </Part>
        <DangerZone words={dangerWords()} />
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
  const today = recorded(planToday(), "today");
  // This week's pages still to go live, as Plan shows them; unread is never zero.
  const toGo = today.then((day) => recorded(readWeekToGo(day), "week")).catch(() => null);
  const [month, shell, planned] = await Promise.all([recorded(readMonthGot(), "month"), recorded(readInFlight(), "shell"), toGo, today]);
  return (
    <MonthPanel
      got={month.got}
      context={{
        timeZone: month.timeZone,
        planned,
        // `live` does not depend on the stop window, so no settings read is needed.
        first: nextPageOf(shell, 0).live,
      }}
    />
  );
}

async function Account(): Promise<React.JSX.Element> {
  // The shortcuts need the blog address; without it the card still stands, with Help and no blog link.
  const [card, blog] = await Promise.all([recorded(readAccountCard(), "account"), recorded(readBlog(), "shell").catch(() => null)]);
  return <AccountPanel account={card.account} pages={card.pages} blog={blog} words={accountWords()} />;
}
