// The paying-customer mails' status words, headlines and row labels, apart from `mail.ts`, which may only shrink.
// Pills and row labels are sentence case; headlines are Title Case (DESIGN › Screen rules, *Title Case*).
import type { CopyPartition } from "../registry.ts";

export const MAIL_STATUS_COPY = Object.freeze({
  "mail.paid.fact.price": "Price",
  "mail.setupReminder.step": "Step {step} of {steps}",
  "mail.setupReminder.row.pay": "Payment",
  "mail.setupReminder.row.setup": "Check what we found and paste one line",
  "mail.setupReminder.row.live": "Your first page goes live",
  "mail.account.setup_done.pill": "Setup done",
  "mail.account.setup_done.heading": "{n} Pages Planned This Week",
  "mail.account.setup_done.one.heading": "One Page Planned This Week",
  "mail.account.setup_done.none.heading": "Your First Check Is Done",
  "mail.account.connected.pill": "Connected",
  "mail.account.connected.heading": "Your Website Is Connected",
  "mail.account.second_purchase.heading": "We Took a Second Payment",
  "mail.account.hosting_end.left": "{days} days left",
  "mail.account.hosting_end.left.one": "1 day left",
  "mail.account.hosting_end.seven_days.heading": "Your Pages Go Offline Soon",
  "mail.account.hosting_end.access_ended.heading": "Your Access Has Ended",
  "mail.account.destinationBroken.heading": "Your Pages Can’t Reach Your Website",
  "mail.account.address_moved.heading": "Your Sign-In Address Changed",
  "mail.draftReady.waiting.heading": "Your Page Waits for Your Website",
  "mail.published.heading": "Your First Page Is Live",
  "mail.published.not_found.heading": "We Can’t Find Your First Page",
  "mail.published.not_confirmed.heading": "We Couldn’t Check Your First Page",
}) satisfies CopyPartition;
