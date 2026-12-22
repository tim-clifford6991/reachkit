// The parts every selling note shares: the deadline as text with its clock, the price block holding the one Start, the guarantee under it, the places line.
// Every figure is `launch.ts`'s at send; after the sale the block is the plain price and nothing names a deadline or a place.
import { launchState, offerSlots, phaseAt, priceAt } from "@/lib/account/offer/launch";
import { OFFER_PLACES } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { CopyVars, MailBlock } from "../../blocks/types";
import { firstLinesText, firstPageHref, guaranteeBlocks, reportHref } from "../first-page";

const START = "mail.nurture.action" satisfies CopyKey;
const NOT_LIVE = "first-page.not-live" satisfies CopyKey;
const LEFT = "mail.deadline.left" satisfies CopyKey;
const LEFT_LAST = "mail.deadline.left.last" satisfies CopyKey;
const TIMER = "offer.banner.timer" satisfies CopyKey;
const OPEN_PLACES = "mail.deadline.open.body.3" satisfies CopyKey;
const PLACES = "mail.deadline.places" satisfies CopyKey;
const PLACES_GONE = "mail.deadline.places.gone" satisfies CopyKey;

/** The lead's free page as mailed: its title and the page itself. */
export interface NotePage {
  readonly leadId: string;
  readonly title: string;
  readonly markdown: string;
}

/** UTC calendar days from the send day to the sale's last day, both counted: 29 Dec gives 3, 31 Dec gives 1. */
export function daysLeft(at: Date): number {
  return Math.floor((launchState(at).ends - 1) / DAY_MS) - Math.floor(at.getTime() / DAY_MS) + 1;
}

/** Every slot a selling note's sentences take at `at`. */
export function noteVars(domain: string, at: Date, weekPages: number): CopyVars {
  const slots = offerSlots(at);
  return {
    ...slots,
    price: priceAt(at),
    domain,
    weekPages,
    days: daysLeft(at),
    endsAt: copy("mail.deadline.endsAt", { endsOn: slots.endsOn }),
  };
}

/** The page in its frame, unpublished: title, first lines, the badge, linked to its own address. */
export function pageFrame(page: NotePage): MailBlock {
  return { block: "pageBody", pageTitle: page.title, written: true, markdown: firstLinesText(page.markdown), badge: NOT_LIVE, pageHref: firstPageHref(page.leadId) };
}

/** The places line, stamped at send: who gets the bonuses while none is taken, the places left, or that all are taken. */
function placesLine(left: number | null, vars: CopyVars): MailBlock[] {
  if (left === null) return [];
  if (left === OFFER_PLACES) return [{ block: "paragraph", text: OPEN_PLACES, vars }];
  return [{ block: "paragraph", text: left > 0 ? PLACES : PLACES_GONE, vars: { ...vars, left } }];
}

/** The clock picture's address, absolute since a mail has no origin. */
const clockSrc = (at: Date): string => new URL(`/offer/clock/${phaseAt(at).sale.phase}`, env.NEXT_PUBLIC_APP_URL).toString();

/** From the deadline line to the places line. `timer` is for a mail whose headline already counts the days; `left` is `null` where not read. */
export function sellingBlocks(a: { domain: string; at: Date; vars: CopyVars; left: number | null; timer?: boolean }): MailBlock[] {
  const sale = launchState(a.at).arm === "before";
  // The day count is true only at send, so it stays in the plain text; beside the clock the HTML names the end alone.
  const twin: CopyKey = a.timer === true ? TIMER : daysLeft(a.at) > 1 ? LEFT : LEFT_LAST;
  return [
    ...(sale ? [{ block: "clock", src: clockSrc(a.at), vars: a.vars, twin } as const] : []),
    // The report's own Start opens checkout with its scan: a link that started one would be opened by every link scanner.
    { block: "priceBlock", at: a.at, action: { label: START, labelVars: { price: priceAt(a.at) }, href: reportHref(a.domain, "#start") } },
    ...guaranteeBlocks(a.at),
    ...(sale ? placesLine(a.left, a.vars) : []),
  ];
}
