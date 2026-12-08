// The launch's three deadline mails, sent as `nurture` notes: each names the hours left as the absolute end, since a mail cannot tick.
import { offerSlots, priceAt } from "@/lib/account/offer/launch";
import { NURTURE_MAX_TOUCHES, OFFER_PLACES, WEEK_PLAN } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, MailBlock } from "../../blocks/types";
import type { OptOutControl } from "../../shell/compose";
import { optOutControlFor } from "../first-page";

/** Opening day, 72 hours left, last day. */
export type DeadlineMail = "open" | "three" | "last";

const OPEN_PLACES = "mail.deadline.open.body.3" satisfies CopyKey;
const PLACES = "mail.deadline.places" satisfies CopyKey;
const PLACES_GONE = "mail.deadline.places.gone" satisfies CopyKey;
const GUARANTEE = "offer.guarantee.title" satisfies CopyKey;
const GUARANTEE_LINE = "offer.guarantee.line" satisfies CopyKey;
// The opening day's preheader is the offer card's own lock line.
const OPEN_PREHEADER = "offer.locked.never" satisfies CopyKey;

export interface DeadlineLetter {
  subject: CopyKey;
  subjectVars: CopyVars;
  preheader: CopyKey;
  preheaderVars: CopyVars;
  blocks: readonly MailBlock[];
  reason: CopyKey;
  reasonVars: CopyVars;
  optOut: OptOutControl;
}

/** The places line: opening day names the places while none is taken; otherwise how many are left, or that all are taken. */
function placesLine(mail: DeadlineMail, left: number | null, vars: CopyVars): MailBlock[] {
  if (left === null || (mail === "open" && left === 0)) return [];
  if (mail === "open" && left === OFFER_PLACES) return [{ block: "paragraph", text: OPEN_PLACES, vars }];
  return [{ block: "paragraph", text: left > 0 ? PLACES : PLACES_GONE, vars: { ...vars, left } }];
}

/** `left` is the founding places open when sent, `null` where the count was not read. */
export function buildDeadline(a: { email: string; domain: string; mail: DeadlineMail; at: Date; left: number | null }): DeadlineLetter {
  const slots = offerSlots(a.at);
  const vars: CopyVars = {
    price: priceAt(a.at),
    listPrice: slots.standardPrice,
    endsOn: slots.endsOn,
    saving: slots.saving,
    yearSaving: slots.yearSaving,
    endsAt: copy("mail.deadline.endsAt", { endsOn: slots.endsOn }),
    domain: a.domain,
    weekPages: WEEK_PLAN.days,
    places: slots.places,
    guaranteeDays: slots.guaranteeDays,
  };
  const subject = `mail.deadline.${a.mail}.subject` as const;
  return {
    subject,
    subjectVars: vars,
    preheader: a.mail === "open" ? OPEN_PREHEADER : `mail.deadline.${a.mail}.preheader`,
    preheaderVars: vars,
    blocks: [
      { block: "heading", text: subject, vars },
      { block: "paragraph", text: `mail.deadline.${a.mail}.body.1`, vars },
      { block: "paragraph", text: `mail.deadline.${a.mail}.body.2`, vars },
      ...placesLine(a.mail, a.left, vars),
      // The report's own Start opens checkout with its scan: a link that started one would be opened by every link scanner.
      { block: "action", label: "mail.nurture.action", labelVars: vars, href: new URL(`/scan/${a.domain}#start`, env.NEXT_PUBLIC_APP_URL).toString() },
      // The guarantee under the button, by the offer card's one name and one line.
      { block: "paragraph", text: GUARANTEE, vars },
      { block: "paragraph", text: GUARANTEE_LINE },
    ],
    reason: "mail.reason.deadline",
    reasonVars: { domain: a.domain, touches: NURTURE_MAX_TOUCHES },
    optOut: optOutControlFor(a.email),
  };
}
