// BUILD §4.2 — at most three touches a domain per address, at 24h, 72h and 168h, stopping on conversion or opt-out.
// Each touch's subject and line are indexed by a touch-number type with no fourth entry, so a fourth touch does not compile.
// The one lead kind registered `stoppable: 'opt-out'`: the address-wide suppression store exists to stop this mail.
import { WEEK_PLAN } from "@/lib/config/constants";
import { offerSlots, phaseAt, priceAt } from "@/lib/account/offer/launch";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { offerLine, optOutControlFor, startBlocks, type LeadMail } from "../first-page";

const REASON = "mail.reason.nurture" satisfies CopyKey;

/** The price a mail sent at `at` offers, as a phrase inside another line. */
export function offerPriceAt(at: Date): string {
  const { text, vars } = offerLine(at);
  return copy(text, vars);
}

/** 1, 2 or 3 — REQ-010 c9's "at most three", stated as a type. */
export type NurtureTouch = 1 | 2 | 3;

const SUBJECTS: readonly [CopyKey, CopyKey, CopyKey] = [
  "mail.nurture.subject.1",
  "mail.nurture.subject.2",
  "mail.nurture.subject.3",
];

// The last note's inbox line names the launch price and its end only while the launch runs.
function preheaderOf(touch: NurtureTouch, at: Date): CopyKey {
  if (touch !== 3) return `mail.nurture.preheader.${touch}`;
  return phaseAt(at).phase === "launch" ? "mail.nurture.preheader.3.launch" : "mail.nurture.preheader.3";
}

const BODIES: readonly [CopyKey, CopyKey, CopyKey] = [
  "mail.nurture.body.1",
  "mail.nurture.body.2",
  "mail.nurture.body.3",
];

export function buildNurture(a: {
  email: string;
  domain: string;
  touch: NurtureTouch;
  /** When it is sent, which decides the price it offers. */
  at?: Date;
}): LeadMail {
  const at = a.at ?? new Date();
  const index = a.touch - 1;
  return {
    subject: SUBJECTS[index] as CopyKey,
    preheader: preheaderOf(a.touch, at),
    preheaderVars: { domain: a.domain, price: priceAt(at), endsOn: offerSlots(at).endsOn },
    reason: REASON,
    blocks: [
      // Opens on its subject line, so the inbox row and the mail's first line cannot differ.
      { block: "heading", text: SUBJECTS[index] as CopyKey },
      { block: "paragraph", text: BODIES[index] as CopyKey, vars: { domain: a.domain, weekPages: String(WEEK_PLAN.days), offer: offerPriceAt(at) } },
      // S20's one solid button on this mail is the offer.
      ...startBlocks(a.domain, at),
    ],
    optOut: optOutControlFor(a.email),
  };
}
