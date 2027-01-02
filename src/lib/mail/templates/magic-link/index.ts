// BUILD §13 — the sign-in link a completed payment sends, as a block list only. No opt-out: this
// mail is the credential, and an unsubscribe that reached it would lock a paying customer out
// (`stoppable: false`). `href` arrives built and is required, so the action can never point
// nowhere.
import type { PlanPrice } from "@/lib/account/billing";
import { euros } from "@/lib/account/offer/launch";
import { OFFER_PLACES, WEEK_PLAN } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, FactRow, MailBlock } from "../../blocks/types";

const SUBJECT = "mail.magicLink.subject" satisfies CopyKey;
const HEADING = "mail.magicLink.heading" satisfies CopyKey;
const BODY = "mail.magicLink.body" satisfies CopyKey;
const PREHEADER = "mail.magicLink.preheader" satisfies CopyKey;
const ACTION = "mail.magicLink.action" satisfies CopyKey;
const SIGNS_IN = "mail.signsIn" satisfies CopyKey;
const FACT_FOR = "mail.magicLink.fact.for" satisfies CopyKey;
const REASON = "mail.reason.magicLink" satisfies CopyKey;
const PAID_SUBJECT = "mail.magicLink.paid.subject" satisfies CopyKey;
const PAID_HEADING = "mail.magicLink.paid.heading" satisfies CopyKey;
const PAID_RECEIVED = "mail.magicLink.paid.received" satisfies CopyKey;
const PAID_PAGE_FIRST = "flow.paid.line" satisfies CopyKey;
const PAID_REASON = "mail.reason.paid" satisfies CopyKey;
const PAID_LINE = "mail.magicLink.paid.line" satisfies CopyKey;
// A business with no website: we buy and connect its name, so it has no record to add.
const PAID_SITE_PREHEADER = "mail.magicLink.paid.site.preheader" satisfies CopyKey;
const PAID_SITE_LINE = "mail.magicLink.paid.site.line" satisfies CopyKey;
const PAID_BODY = "mail.magicLink.paid.body" satisfies CopyKey;
const PAID_ACTION = "mail.magicLink.paid.action" satisfies CopyKey;
const PAID_PREHEADER = "mail.magicLink.paid.preheader" satisfies CopyKey;
const BACK_PREHEADER = "mail.account.chase.preheader" satisfies CopyKey;
const BACK_SUBJECT = "mail.cameBack.subject" satisfies CopyKey;
const BACK_HEADING = "signin.heading" satisfies CopyKey;
const BACK_LINE = "mail.cameBack.line" satisfies CopyKey;
const BACK_ONE = "mail.cameBack.one" satisfies CopyKey;
const BACK_PAGES = "mail.cameBack.pages" satisfies CopyKey;
const BACK_PAUSED = "mail.cameBack.paused" satisfies CopyKey;
const BACK_REASON = "mail.reason.cameBack" satisfies CopyKey;
const REACH_A_PERSON = "mail.account.reach_a_person" satisfies CopyKey;
const PLACE = "offer.billing.place" satisfies CopyKey;
const FOUNDER = "mail.founder.paid" satisfies CopyKey;
const FOUNDER_PLACE = "mail.founder.paid.place" satisfies CopyKey;

export interface AccountMail {
  readonly subject: CopyKey;
  readonly subjectVars?: CopyVars;
  /** The inbox line after the subject; absent only where its sentence waits on review. */
  readonly preheader?: CopyKey;
  readonly preheaderVars?: CopyVars;
  readonly blocks: readonly MailBlock[];
  /** S20's footer line. */
  readonly reason?: CopyKey;
}

/** The button of every mail that carries a sign-in link, and the line that says so. */
export function signInAction(label: CopyKey, href: string): MailBlock[] {
  return [{ block: "action", label, href }, { block: "paragraph", text: SIGNS_IN, tone: "quiet" }];
}

/** SPEC §8's sign-in mail: heading, line, the action straight after with its line, then the address as a fact row,
 *  so someone sent it at an unfamiliar address sees that beside the button. */
export function buildMagicLink(a: { href: string; address: string }): AccountMail {
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    reason: REASON,
    blocks: [
      { block: "heading", text: HEADING },
      { block: "paragraph", text: BODY },
      ...signInAction(ACTION, a.href),
      { block: "facts", items: [{ label: FACT_FOR, value: a.address }] },
    ],
  };
}

/** How a customer's pages stand once their account is back. */
export interface CameBack {
  /** A page of theirs is live on an address we host. */
  readonly hosting: boolean;
  /** Publishing is off, as they left it. */
  readonly paused: boolean;
}

/** A customer whose account a new payment brought back: what is running, how their pages stand, and the way in. */
export function buildCameBack(a: { href: string; address: string } & CameBack): AccountMail {
  const say = (text: CopyKey): MailBlock => ({ block: "paragraph", text });
  return {
    subject: BACK_SUBJECT,
    preheader: BACK_PREHEADER,
    reason: BACK_REASON,
    blocks: [
      { block: "heading", text: BACK_HEADING },
      say(BACK_LINE),
      say(BACK_ONE),
      ...(a.hosting ? [say(BACK_PAGES)] : []),
      ...(a.paused ? [say(BACK_PAUSED)] : []),
      ...signInAction(ACTION, a.href),
      { block: "facts", items: [{ label: FACT_FOR, value: a.address }] },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

/** What a payment opened: the founding place where one is held, then "You're In". Shared by the chase, the same occasion. */
export function paidOpening(place: number | null): MailBlock[] {
  return [
    ...(place === null ? [] : [{ block: "pill", text: PLACE, vars: { place, places: OFFER_PLACES } } as const]),
    { block: "heading", text: PAID_HEADING },
  ];
}

/** The plan, and the price as Stripe holds it; an unread price is left out, never guessed. */
function planRows(plan: PlanPrice | null, name: { name: string; first: number } | null): FactRow[] {
  const rows: FactRow[] = [{ label: "settings.billing.plan", value: copy("plan.single", { weekPages: WEEK_PLAN.days }) }];
  const named: FactRow[] = name === null ? [] : [{ label: "settings.billing.name", value: copy("settings.billing.name.first", { name: name.name, first: euros(name.first * 100) }) }];
  if (plan === null) return [...rows, ...named];
  const price = euros(plan.cents);
  const value = plan.launch ? copy("offer.setup.place.line", { price }) : `${price} ${copy("price.interval")}`;
  return [
    ...rows,
    { label: "mail.paid.fact.price", value },
    ...(plan.siteCents === undefined ? [] : [{ label: "settings.billing.site", value: `${copy("plan.site")}, ${euros(plan.siteCents)} ${copy("price.interval")}` } as const]),
    ...named,
  ];
}

/** The same mail after a payment: it leads with the payment, since that is what the buyer is waiting to hear. `pageFirst`: bought from their free page. */
export function buildPaidMagicLink(a: { href: string; address: string; place: number | null; plan: PlanPrice | null; name?: { name: string; first: number } | null; pageFirst: boolean }): AccountMail {
  const name = a.name ?? null, site = name !== null || a.plan?.siteCents !== undefined;
  return {
    subject: PAID_SUBJECT,
    ...(name === null ? { preheader: PAID_PREHEADER } : { preheader: PAID_SITE_PREHEADER, preheaderVars: { name: name.name } }),
    reason: PAID_REASON,
    blocks: [
      ...paidOpening(a.place),
      { block: "paragraph", text: PAID_RECEIVED },
      ...(name !== null ? [{ block: "paragraph", text: PAID_SITE_LINE, vars: { name: name.name } } as const] : site ? [] : [{ block: "paragraph", text: PAID_LINE } as const]),
      ...(a.pageFirst ? [{ block: "paragraph", text: PAID_PAGE_FIRST } as const] : []),
      { block: "facts", items: planRows(a.plan, name), face: "body" },
      { block: "paragraph", text: PAID_BODY },
      ...signInAction(PAID_ACTION, a.href),
      { block: "facts", items: [{ label: FACT_FOR, value: a.address }] },
      // The setup call is a founding place's alone; no place, or an unread one, gets the reply line.
      { block: "founder", text: a.place === null ? FOUNDER : FOUNDER_PLACE },
    ],
  };
}
