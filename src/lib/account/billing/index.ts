// src/lib/account/billing/index.ts — BUILD §13
//
// **The module's whole public interface.** `eslint.config.mjs`'s
// `no-billing-internal-import` fence makes this file the only way in:
// nothing outside `src/lib/account/billing/**` may import a file under it,
// so every symbol another module is allowed to know about is named here and
// every symbol that is not named here is private by construction.
//
// The lint fence is the lintable half — "nothing outside `src/lib/account/billing/**` may import
// `users.paid_through`'s reader or re-derive access from `plan_status`". Its behavioural half, that
// no other module computes an access predicate of its own, is
// `tests/account/billing/single-gate.test.ts`, which the fence does not replace: a fence catches an
// import, and "computes no predicate of their own" is not a lexical property. Deleting that test
// because the lint rule exists would leave a check that looks like it holds and does not.
//
// `billingStore` is the module's rows, for the jobs and mails that list accounts and sites.
export { accessCause, accountsWithAccess, hasActiveAccess, payingSitesAt, sitesWithActiveAccess, type AccessCause } from "./gate";
export { accessEndedAt, hasEnded, NO_PLAN_RUNNING, type AccessAccount } from "./status";
export { servingStateOf } from "./hosted-serving";
export {
  billingSummary,
  pagesOfflineOn,
  type BillingSummary,
  type BillingSummaryResult,
  type PlanState,
} from "./summary";
export { monthEnding, monthGot, periodEnding, type MonthGot } from "./month";
export { PORTAL_FEATURES, portalLink, type PortalLinkResult } from "./portal";
export { endSubscriptionNow, onRefundOrDispute, type EndSubscriptionNow } from "./end-now";
export { applyPaidRestart, restartFromCheckout, startAgain, type RestartOutcome, type StartAgain } from "./restart";
export { anotherName, nameAllBack, nameBoughtByHand, nameChosen, nameOf, namePaid, nameShown, namesOwed, settleName, type NameShown } from "./name-order";
export { askForOwner, mailOnce, nameLost, nameStands, ownerSaved, ownersMissing, type NameStand } from "./name-owner";
export { checkConfirmation, confirmationsOpen, nameToConfirm, type NameToConfirm } from "./name-confirm";
export { keepName, namesDue, nameYearEuros } from "./name-year";
export { endedUnpaid, planOf, planOfUser, type PlanPrice } from "./plan-price";
export {
  onSubscriptionEvent,
  openSubscription,
  renewalsAwaited,
  renewFromStripe,
  type SubscriptionEventOutcome,
} from "./events";
export {
  hostingEndNoticesDue,
  hostedServingEndsAt,
  sitesDueHostingEndNotice,
  type HostingNoticeDue,
} from "./hosting-end";
export { sendHostingEndNotice, type HostingNoticeOutcome } from "./hosting-notices";
export {
  accountsRenewing,
  billingStore,
  supabaseBillingStore,
  type BillingStore,
  type BillingRow,
  type HostingRow,
  type HostingNotice,
  type PeriodPageRow,
  type SubscriptionFacts,
} from "./store";
