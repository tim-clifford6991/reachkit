// BUILD §13 — the `account` mails, as block lists only; `stoppable: false`, since each is about
// money that left a bank. Every one names a way to reach a person, appended by the builders here so
// no mail can drop it. The chase never asks for payment again: no checkout URL, price key or
// `src/lib/account/checkout/**` import.
import { WEEK_PLAN } from "@/lib/config/constants";
import { measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import { appHref } from "../../retention/mail";
import type { CopyVars } from "../../blocks/types";
import { paidOpening, signInAction, type AccountMail } from "../magic-link";

/** A mail about a customer's own name, with its own footer reason. */
interface SiteMail extends AccountMail {
  preheaderVars: CopyVars;
  reason: CopyKey;
}

/** Which of the two notices this is: two subjects, one body. */
export type HostingEndOccasion = "access_ended" | "seven_days";

const CHASE_SUBJECT = "mail.account.chase.subject" satisfies CopyKey;
const CHASE_PREHEADER = "mail.account.chase.preheader" satisfies CopyKey;
const CHASE_LINK_READY = "mail.account.chase.link_ready" satisfies CopyKey;
const CHASE_ACTION = "mail.magicLink.action" satisfies CopyKey;
const SECOND_PURCHASE_SUBJECT = "mail.account.second_purchase.subject" satisfies CopyKey;
const SECOND_PURCHASE_PREHEADER = "mail.account.second_purchase.preheader" satisfies CopyKey;
const SECOND_PURCHASE_HEADING = "mail.account.second_purchase.heading" satisfies CopyKey;
const ADDRESS_MOVED_HEADING = "mail.account.address_moved.heading" satisfies CopyKey;
const HOSTING_END_LEFT = "mail.account.hosting_end.left" satisfies CopyKey;
const HOSTING_END_LEFT_ONE = "mail.account.hosting_end.left.one" satisfies CopyKey;
const NEEDS_YOU = "calendar.stage.needs-you" satisfies CopyKey;
const BROKEN_HEADING = "mail.account.destinationBroken.heading" satisfies CopyKey;
const ADDRESS_MOVED_SUBJECT = "mail.account.address_moved.subject" satisfies CopyKey;
const ADDRESS_MOVED_PREHEADER = "mail.account.address_moved.preheader" satisfies CopyKey;
const ADDRESS_MOVED = "mail.account.address_moved" satisfies CopyKey;
const NO_SECOND_SUBSCRIPTION = "mail.account.no_second_subscription" satisfies CopyKey;
const SECOND_ENDS_ON = "mail.account.second_purchase.ends_on" satisfies CopyKey;
const SECOND_ASK = "mail.account.second_purchase.ask" satisfies CopyKey;
const CLOSED_SUBJECT = "mail.account.closed_payment.subject" satisfies CopyKey;
const CLOSED_PREHEADER = "mail.account.closed_payment.preheader" satisfies CopyKey;
const CLOSED_HEADING = "mail.account.closed_payment.heading" satisfies CopyKey;
const CLOSED_LINE = "mail.account.closed_payment.line" satisfies CopyKey;
const CLOSED_ASK = "mail.account.closed_payment.ask" satisfies CopyKey;
const REACH_A_PERSON = "mail.account.reach_a_person" satisfies CopyKey;
const DELETED_SUBJECT = "mail.account.deleted.subject" satisfies CopyKey;
const DELETED_STILL_LIVE = "mail.account.deleted.still_live" satisfies CopyKey;
const DELETED_GOODBYE = "mail.account.deleted.goodbye" satisfies CopyKey;
const DELETED_TAKEN_DOWN = "mail.account.deleted.taken_down" satisfies CopyKey;
const DELETED_DNS_RECORD = "mail.account.deleted.dns_record" satisfies CopyKey;
const DELETED_FREE_REPORT = "mail.account.deleted.free_report" satisfies CopyKey;
const DELETED_ERASED_BY = "mail.account.deleted.erased_by" satisfies CopyKey;
const DELETED_KEPT_REMOVED = "mail.account.deleted.kept_removed" satisfies CopyKey;

/** The mail every deletion sends: what ended, then the pages fact second so a still-live page is never read as taken down, then the rest.
 *  `stillLive` is the pages still live where ReachKit could not reach; absent, not zero, where there are none. */
export function buildGoodbye(a: { stillLive?: number; host?: string; freeReport?: true; erasedBy: string }): AccountMail {
  return {
    subject: DELETED_SUBJECT,
    blocks: [
      { block: "paragraph", text: DELETED_GOODBYE },
      ...(a.stillLive === undefined ? [] : [{ block: "paragraph", text: DELETED_STILL_LIVE, vars: { count: String(a.stillLive) } } as const]),
      // No address means nothing was ever hosted, so the mail says nothing about pages.
      ...(a.host === undefined ? [] : [
        ...(a.stillLive === undefined ? [{ block: "paragraph", text: DELETED_TAKEN_DOWN } as const] : []),
        { block: "paragraph", text: DELETED_DNS_RECORD, vars: { host: a.host } } as const,
      ]),
      ...(a.freeReport === undefined ? [] : [{ block: "paragraph", text: DELETED_FREE_REPORT } as const]),
      { block: "paragraph", text: DELETED_ERASED_BY, vars: { date: a.erasedBy } },
      { block: "paragraph", text: DELETED_KEPT_REMOVED },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

const HOSTING_END_SUBJECT: Readonly<Record<HostingEndOccasion, CopyKey>> = Object.freeze({
  access_ended: "mail.account.hosting_end.access_ended.subject",
  seven_days: "mail.account.hosting_end.seven_days.subject",
});
const HOSTING_END_HEADING: Readonly<Record<HostingEndOccasion, CopyKey>> = Object.freeze({
  access_ended: "mail.account.hosting_end.access_ended.heading",
  seven_days: "mail.account.hosting_end.seven_days.heading",
});
const HOSTING_END_PREHEADER = "mail.account.hosting_end.preheader" satisfies CopyKey;
const HOSTING_END_STOPS_ON = "mail.account.hosting_end.stops_on" satisfies CopyKey;
const HOSTING_END_KEEP = "settings.billing.ended.pages" satisfies CopyKey;
const HOSTING_END_SAVED = "settings.billing.ended.line" satisfies CopyKey;
const HOSTING_END_EXPORT_STAYS = "mail.account.hosting_end.export_stays" satisfies CopyKey;
const HOSTING_END_UNPAID = "mail.account.hosting_end.unpaid" satisfies CopyKey;
const NOTHING_CHARGED = "mail.cancellation.preheader" satisfies CopyKey;
const START_AGAIN = "mail.winback.action" satisfies CopyKey;
const SITE_NAMED_SUBJECT = "mail.site.named.subject" satisfies CopyKey;
const SITE_NAMED_PREHEADER = "mail.site.named.preheader" satisfies CopyKey;
const SITE_NAMED_PREHEADER_CONFIRMED = "mail.site.named.preheader.confirmed" satisfies CopyKey;
const SITE_NAMED_CONFIRM = "mail.site.named.confirm" satisfies CopyKey;
const SITE_NAMED_CONFIRM_WHY = "mail.site.named.confirm.why" satisfies CopyKey;
const SITE_NAMED_MISSING = "mail.site.named.missing" satisfies CopyKey;
const SITE_NAMED_HEADING = "mail.site.named.heading" satisfies CopyKey;
const SITE_NAMED_BODY = "mail.site.named.body" satisfies CopyKey;
const SITE_NAMED_ACTION = "mail.site.named.action" satisfies CopyKey;
const SITE_NAMED_REASON = "mail.reason.siteNamed" satisfies CopyKey;
const SITE_CONFIRM_SUBJECT = "mail.site.confirm.subject" satisfies CopyKey;
const SITE_CONFIRM_SUBJECT_LAST = "mail.site.confirm.subject.last" satisfies CopyKey;
const SITE_CONFIRM_PREHEADER = "mail.site.confirm.preheader" satisfies CopyKey;
const SITE_CONFIRM_PREHEADER_LAST = "mail.site.confirm.preheader.last" satisfies CopyKey;
const SITE_CONFIRM_HEADING = "mail.site.confirm.heading" satisfies CopyKey;
const SITE_CONFIRM_BODY = "mail.site.confirm.body" satisfies CopyKey;
const SITE_CONFIRM_HOW = "mail.site.confirm.how" satisfies CopyKey;
const SITE_CONFIRM_WHY = "overview.confirm.why" satisfies CopyKey;
const SITE_CONFIRM_MISSING = "mail.site.confirm.missing" satisfies CopyKey;
const SITE_CONFIRM_ACTION = "overview.site.action" satisfies CopyKey;
const SITE_CONFIRM_REASON = "mail.reason.siteConfirm" satisfies CopyKey;
const SITE_HOLD_SUBJECT = "mail.site.hold.subject" satisfies CopyKey;
const SITE_HOLD_PREHEADER = "mail.site.hold.preheader" satisfies CopyKey;
const SITE_HOLD_HEADING = "overview.hold.title.name" satisfies CopyKey;
const SITE_HOLD_LINE = "overview.hold.line" satisfies CopyKey;
const SITE_HOLD_HOW = "overview.hold.how" satisfies CopyKey;
const SITE_HOLD_REASON = "mail.reason.siteHold" satisfies CopyKey;
const SITE_LOST_SUBJECT = "mail.site.lost.subject" satisfies CopyKey;
const SITE_LOST_PREHEADER = "mail.site.lost.preheader" satisfies CopyKey;
const SITE_LOST_HEADING = "mail.site.lost.heading" satisfies CopyKey;
const SITE_LOST_CHOICE = "overview.site.lost.choice" satisfies CopyKey;
const SITE_LOST_BY = "mail.site.lost.by" satisfies CopyKey;
const SITE_LOST_ACTION = "mail.site.lost.action" satisfies CopyKey;
const SITE_LOST_REASON = "mail.reason.siteLost" satisfies CopyKey;
const SITE_OWNER_SUBJECT = "mail.site.details.subject" satisfies CopyKey;
const SITE_OWNER_PREHEADER = "mail.site.details.preheader" satisfies CopyKey;
const SITE_OWNER_HEADING = "mail.site.details.heading" satisfies CopyKey;
const SITE_OWNER_BODY = "mail.site.details.body" satisfies CopyKey;
const SITE_OWNER_RISK = "mail.site.details.risk" satisfies CopyKey;
const SITE_OWNER_ACTION = "mail.site.details.action" satisfies CopyKey;
const SITE_OWNER_REASON = "mail.reason.siteDetails" satisfies CopyKey;
const SITE_REFUSED_SUBJECT = "mail.site.details.refused.subject" satisfies CopyKey;
const SITE_REFUSED_HEADING = "mail.site.details.refused.heading" satisfies CopyKey;
const SITE_REFUSED_PREHEADER = "mail.site.details.refused.preheader" satisfies CopyKey;
const SITE_REFUSED_BODY = "overview.site.unfinished.refused" satisfies CopyKey;
const SITE_REFUSED_REASON = "mail.reason.siteDetails.refused" satisfies CopyKey;
const NAME_YEAR_SUBJECT = "mail.account.name_year.subject" satisfies CopyKey;
const NAME_YEAR_PREHEADER = "mail.account.name_year.preheader" satisfies CopyKey;
const NAME_YEAR_HEADING = "mail.account.name_year.heading" satisfies CopyKey;
const NAME_YEAR_BODY = "mail.account.name_year.body" satisfies CopyKey;
const NAME_YEAR_NEXT = "mail.account.name_year.next" satisfies CopyKey;
const NAME_YEAR_ACTION = "mail.account.name_year.action" satisfies CopyKey;
const NAME_PRICE_SUBJECT = "mail.account.name_price.subject" satisfies CopyKey;
const NAME_PRICE_PREHEADER = "mail.account.name_price.preheader" satisfies CopyKey;
const NAME_PRICE_HEADING = "mail.account.name_price.heading" satisfies CopyKey;
const NAME_PRICE_BODY = "mail.account.name_price.body" satisfies CopyKey;
const NAME_PRICE_ANSWER = "mail.account.name_price.answer" satisfies CopyKey;
const NAME_PRICE_NEXT = "mail.account.name_price.next" satisfies CopyKey;
const BROKEN_SUBJECT = "mail.account.destinationBroken.subject" satisfies CopyKey;
const BROKEN_PREHEADER = "mail.account.destinationBroken.preheader" satisfies CopyKey;
const BROKEN_LINE = "publish.destination.line.broken" satisfies CopyKey;
const BROKEN_HELD = "mail.account.destinationBroken.held" satisfies CopyKey;
const BROKEN_ACTION = "mail.account.destinationBroken.action" satisfies CopyKey;

/** The chase with an open account: the payment succeeded, here is the way in, here is a person. */
export function buildChaseWithLink(a: { href: string; place?: number | null }): AccountMail {
  return {
    subject: CHASE_SUBJECT,
    preheader: CHASE_PREHEADER,
    blocks: [
      ...paidOpening(a.place ?? null),
      { block: "paragraph", text: CHASE_LINK_READY },
      ...signInAction(CHASE_ACTION, a.href),
      { block: "paragraph", text: REACH_A_PERSON },
    ],
  };
}

/** A second charged purchase bought no second subscription, and where to ask about that payment. `endsOn`: the day the
 *  running one ends, where they had cancelled it. */
export function buildSecondPurchase(endsOn: string | null = null): AccountMail {
  return {
    subject: SECOND_PURCHASE_SUBJECT,
    preheader: SECOND_PURCHASE_PREHEADER,
    blocks: [
      { block: "heading", text: SECOND_PURCHASE_HEADING },
      { block: "paragraph", text: NO_SECOND_SUBSCRIPTION },
      ...(endsOn === null ? [] : [{ block: "paragraph", text: SECOND_ENDS_ON, vars: { date: endsOn } } as const]),
      { block: "notice", text: SECOND_ASK },
    ],
  };
}

/** A payment for a deleted account, which opened nothing. */
export function buildClosedPayment(): AccountMail {
  return {
    subject: CLOSED_SUBJECT,
    preheader: CLOSED_PREHEADER,
    blocks: [
      { block: "heading", text: CLOSED_HEADING },
      { block: "paragraph", text: CLOSED_LINE },
      { block: "notice", text: CLOSED_ASK },
    ],
  };
}

/** Sent to the old address saying the account now signs in elsewhere. It names neither address: the
 * old is where it lands, and the new would put a live sign-in address in a mailbox being left. No
 * action, since its reader may not be who made the change. */
export function buildAddressMoved(): AccountMail {
  return {
    subject: ADDRESS_MOVED_SUBJECT,
    preheader: ADDRESS_MOVED_PREHEADER,
    blocks: [
      { block: "heading", text: ADDRESS_MOVED_HEADING },
      { block: "paragraph", text: ADDRESS_MOVED },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** Access has ended, or the pages go offline within the week: the day they stop and that the export stays open, as two blocks
 * so neither can be dropped silently, then the way back. `stopsOn` is in the customer's zone, `null` with no page live. */
export function buildHostingEnd(a: {
  occasion: HostingEndOccasion;
  stopsOn: string | null;
  /** Whole days until serving stops, rounded up at send, so a late reminder never overstates them. */
  daysLeft?: number;
  /** Stripe ended the plan because its payment failed. */
  unpaid?: boolean;
}): AccountMail {
  return {
    subject: HOSTING_END_SUBJECT[a.occasion],
    preheader: a.stopsOn === null ? NOTHING_CHARGED : HOSTING_END_PREHEADER,
    blocks: [
      ...(a.daysLeft === undefined
        ? []
        : [a.daysLeft === 1 ? ({ block: "pill", text: HOSTING_END_LEFT_ONE } as const) : ({ block: "pill", text: HOSTING_END_LEFT, vars: { days: a.daysLeft } } as const)]),
      { block: "heading", text: HOSTING_END_HEADING[a.occasion] },
      ...(a.unpaid === true ? [{ block: "paragraph", text: HOSTING_END_UNPAID } as const] : []),
      ...(a.stopsOn === null ? [{ block: "paragraph", text: HOSTING_END_SAVED, vars: { weekPages: String(WEEK_PLAN.days) } } as const] : [
        { block: "paragraph", text: a.occasion === "seven_days" ? HOSTING_END_KEEP : HOSTING_END_STOPS_ON, vars: { date: a.stopsOn } } as const,
        { block: "paragraph", text: HOSTING_END_EXPORT_STAYS } as const,
      ]),
      { block: "action", label: START_AGAIN, href: appHref("/app/settings/account#billing"), variant: "primary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** The customer's bank wants the year's charge confirmed before we renew their name; `href` is Stripe's own page for that invoice. */
export function buildNameYear(a: { name: string; price: string; by: string; href: string }): AccountMail {
  return {
    subject: NAME_YEAR_SUBJECT,
    subjectVars: { name: a.name },
    preheader: NAME_YEAR_PREHEADER,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: NAME_YEAR_HEADING },
      { block: "paragraph", text: NAME_YEAR_BODY, vars: { name: a.name, price: a.price } },
      { block: "paragraph", text: NAME_YEAR_NEXT, vars: { date: a.by, name: a.name } },
      { block: "action", label: NAME_YEAR_ACTION, href: a.href, variant: "primary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** The name's next year costs more than we charge unasked. `date`, the day its paid year ends. */
export function buildNamePrice(a: { name: string; price: string; date: string }): AccountMail {
  return {
    subject: NAME_PRICE_SUBJECT,
    subjectVars: { name: a.name },
    preheader: NAME_PRICE_PREHEADER,
    preheaderVars: { price: a.price },
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: NAME_PRICE_HEADING },
      { block: "paragraph", text: NAME_PRICE_BODY, vars: { name: a.name, date: a.date, price: a.price } },
      { block: "paragraph", text: NAME_PRICE_ANSWER, vars: { date: a.date } },
      { block: "paragraph", text: NAME_PRICE_NEXT, vars: { name: a.name } },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** §9: a destination has needed reconnecting for 24 hours with no sign-in since. Pages are held, how many (one chip), and how to release them.
 *  `measured(held)`, not `measuredZero`: zero held is a real count, and the broken destination is the occasion. */
export function buildDestinationBroken(a: { held: number; href: string; at: Date; host: string }): AccountMail {
  return {
    subject: BROKEN_SUBJECT,
    subjectVars: { host: a.host },
    preheader: BROKEN_PREHEADER,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: BROKEN_HEADING },
      { block: "stats", items: [{ label: BROKEN_HELD, value: measured(a.held, a.at), format: "integer" }] },
      { block: "paragraph", text: BROKEN_LINE, vars: { host: a.host } },
      ...signInAction(BROKEN_ACTION, a.href),
      { block: "paragraph", text: REACH_A_PERSON },
    ],
  };
}

const SITE_BACK_REASON = "mail.reason.siteBack" satisfies CopyKey;
const SITE_BACK_SUBJECT = "mail.site.back.subject" satisfies CopyKey;
const SITE_BACK_PREHEADER = "mail.site.back.preheader" satisfies CopyKey;
const SITE_BACK_HEADING = "mail.site.back.heading" satisfies CopyKey;
const SITE_BACK_BODY = "mail.site.back.body" satisfies CopyKey;
const SITE_BACK_ACTION = "mail.site.back.action" satisfies CopyKey;
const SITE_BACK_HELP = "mail.site.back.help" satisfies CopyKey;
const SITE_HAVE_SUBJECT = "mail.site.have.subject" satisfies CopyKey;
const SITE_HAVE_PREHEADER = "mail.site.have.preheader" satisfies CopyKey;
const SITE_HAVE_HEADING = "mail.site.have.heading" satisfies CopyKey;
const SITE_HAVE_BODY = "mail.site.have.body" satisfies CopyKey;
const SITE_HAVE_SECOND = "mail.site.have.second" satisfies CopyKey;

/** A website was started: the one mail that brings them back to it. */
export function buildSiteBack(a: { path: string }): AccountMail {
  return {
    subject: SITE_BACK_SUBJECT,
    preheader: SITE_BACK_PREHEADER,
    reason: SITE_BACK_REASON,
    blocks: [
      { block: "heading", text: SITE_BACK_HEADING },
      { block: "paragraph", text: SITE_BACK_BODY },
      { block: "action", label: SITE_BACK_ACTION, href: appHref(a.path), variant: "primary" },
      { block: "notice", text: SITE_BACK_HELP },
    ],
  };
}

/** A website was started with an address that has an account: only its mailbox is told so. */
export function buildSiteHave(): AccountMail {
  return {
    subject: SITE_HAVE_SUBJECT,
    preheader: SITE_HAVE_PREHEADER,
    reason: SITE_BACK_REASON,
    blocks: [
      { block: "heading", text: SITE_HAVE_HEADING },
      { block: "paragraph", text: SITE_HAVE_BODY },
      { block: "paragraph", text: SITE_HAVE_SECOND },
      { block: "action", label: CHASE_ACTION, href: appHref("/signin"), variant: "primary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** The registrar's own mail to confirm: the address it went to and the last day to press its link. */
interface ToConfirm {
  readonly email: string;
  readonly date: string;
}

/** The name the customer paid for is registered to them and on their site. `until`, the day its year ends; `confirm`, `null` where nothing is left to confirm. */
export function buildNameRegistered(a: { name: string; until: string; confirm: ToConfirm | null }): SiteMail {
  const { name, until, confirm } = a;
  return {
    subject: SITE_NAMED_SUBJECT,
    subjectVars: { name },
    preheader: confirm === null ? SITE_NAMED_PREHEADER_CONFIRMED : SITE_NAMED_PREHEADER,
    preheaderVars: confirm === null ? { until } : { date: confirm.date },
    reason: SITE_NAMED_REASON,
    blocks: [
      { block: "heading", text: SITE_NAMED_HEADING },
      { block: "paragraph", text: SITE_NAMED_BODY, vars: { name, until } },
      ...(confirm === null
        ? []
        : ([
            { block: "paragraph", text: SITE_NAMED_CONFIRM, vars: { email: confirm.email } },
            { block: "paragraph", text: SITE_NAMED_CONFIRM_WHY, vars: { date: confirm.date } },
            { block: "paragraph", text: SITE_NAMED_MISSING },
          ] as const)),
      { block: "action", label: SITE_NAMED_ACTION, href: appHref("/app"), variant: "primary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** The registrar's mail is still not confirmed. `last`, the reminder before the name goes offline. */
export function buildNameConfirm(a: ToConfirm & { name: string; last: boolean }): SiteMail {
  const { name, email, date, last } = a;
  return {
    subject: last ? SITE_CONFIRM_SUBJECT_LAST : SITE_CONFIRM_SUBJECT,
    subjectVars: last ? { name, date } : { name },
    preheader: last ? SITE_CONFIRM_PREHEADER_LAST : SITE_CONFIRM_PREHEADER,
    preheaderVars: last ? {} : { date },
    reason: SITE_CONFIRM_REASON,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: SITE_CONFIRM_HEADING },
      { block: "paragraph", text: SITE_CONFIRM_BODY, vars: { name } },
      { block: "paragraph", text: SITE_CONFIRM_HOW, vars: { email, date } },
      { block: "paragraph", text: SITE_CONFIRM_WHY },
      { block: "action", label: SITE_CONFIRM_ACTION, href: appHref("/app"), variant: "primary" },
      { block: "notice", text: SITE_CONFIRM_MISSING },
    ],
  };
}

/** The name was switched off because nobody confirmed the registrar's mail. */
export function buildNameHold(a: { name: string; email: string }): SiteMail {
  return {
    subject: SITE_HOLD_SUBJECT,
    subjectVars: { name: a.name },
    preheader: SITE_HOLD_PREHEADER,
    preheaderVars: { name: a.name },
    reason: SITE_HOLD_REASON,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: SITE_HOLD_HEADING, vars: { name: a.name } },
      { block: "paragraph", text: SITE_HOLD_LINE, vars: { name: a.name } },
      { block: "paragraph", text: SITE_HOLD_HOW, vars: { name: a.name, email: a.email } },
      { block: "action", label: SITE_CONFIRM_ACTION, href: appHref("/app"), variant: "primary" },
      { block: "notice", text: SITE_NAMED_MISSING },
    ],
  };
}

/** Why a paid name could not be bought. */
export type LostBecause = "taken" | "price" | "refused";

/** A paid name could not be bought. `price`, all they paid; `by`, the day all of it goes back without an answer. */
export function buildNameLost(a: { name: string; because: LostBecause; price: string; by: string }): SiteMail {
  return {
    subject: SITE_LOST_SUBJECT,
    subjectVars: { name: a.name },
    preheader: SITE_LOST_PREHEADER,
    preheaderVars: { price: a.price },
    reason: SITE_LOST_REASON,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: SITE_LOST_HEADING },
      { block: "paragraph", text: `overview.site.lost.${a.because}`, vars: { name: a.name } },
      { block: "paragraph", text: SITE_LOST_CHOICE, vars: { price: a.price } },
      { block: "paragraph", text: SITE_LOST_BY, vars: { date: a.by } },
      { block: "action", label: SITE_LOST_ACTION, href: appHref("/app"), variant: "primary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** A paid name waits for its owner: nobody gave one yet, or, with `paidOn` null, the registry did not accept a detail. */
export function buildNameOwner(a: { name: string; paidOn: string | null }): SiteMail {
  const { name, paidOn } = a, refused = paidOn === null;
  return {
    subject: refused ? SITE_REFUSED_SUBJECT : SITE_OWNER_SUBJECT,
    subjectVars: { name },
    preheader: refused ? SITE_REFUSED_PREHEADER : SITE_OWNER_PREHEADER,
    preheaderVars: {},
    reason: refused ? SITE_REFUSED_REASON : SITE_OWNER_REASON,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: refused ? SITE_REFUSED_HEADING : SITE_OWNER_HEADING },
      paidOn === null ? { block: "paragraph", text: SITE_REFUSED_BODY, vars: { name } } : { block: "paragraph", text: SITE_OWNER_BODY, vars: { name, date: paidOn } },
      { block: "paragraph", text: SITE_OWNER_RISK },
      { block: "action", label: SITE_OWNER_ACTION, href: appHref("/setup/owner"), variant: "primary" },
      { block: "notice", text: SITE_BACK_HELP },
    ],
  };
}

const HOME_PAGES = "mail.home.ready.pages" satisfies CopyKey;
const HOME_HELP = "mail.home.ready.help" satisfies CopyKey;
const HOME_REASON = "mail.reason.homeReady" satisfies CopyKey;

/** A homepage waits for its customer: ready to read, still waiting after some days, or short of what it cannot stand without. */
export function buildHomepageWaits(a: { mail: "ready" | "needs" | "waits"; name: string; needs: readonly ("offers" | "reach")[] }): SiteMail {
  const { mail, name, needs } = a, two = needs.length > 1;
  const shared: Pick<SiteMail, "preheaderVars" | "reason"> = { preheaderVars: {}, reason: HOME_REASON };
  if (mail === "needs") {
    return {
      ...shared,
      subject: two ? "mail.home.needs.subject.two" : "mail.home.needs.subject",
      preheader: "mail.home.needs.preheader",
      blocks: [
        { block: "heading", text: two ? "setup.preview.needs.title.two" : "setup.preview.needs.title" },
        ...needs.map((need) => ({ block: "paragraph", text: `setup.preview.needs.${need}` }) as const),
        { block: "action", label: "mail.home.needs.action", href: appHref(`/app/business?add=${needs[0]}`), variant: "primary" },
        { block: "notice", text: HOME_HELP },
      ],
    };
  }
  return {
    ...shared,
    subject: `mail.home.${mail}.subject`,
    preheader: `mail.home.${mail}.preheader`,
    blocks: [
      { block: "heading", text: `mail.home.${mail}.heading` },
      { block: "paragraph", text: `mail.home.${mail}.body`, ...(mail === "waits" ? { vars: { name } } : {}) },
      ...(mail === "ready" ? [{ block: "paragraph", text: HOME_PAGES } as const] : []),
      { block: "action", label: `mail.home.${mail}.action`, href: appHref("/setup/preview"), variant: "primary" },
      { block: "notice", text: HOME_HELP },
    ],
  };
}
