// The parts every selling note shares: the price once, the one Start, the guarantee under it.
// Every figure is `launch.ts`'s at send; after the sale the price is the plain one and nothing names a deadline.
import { launchState, offerSlots, priceAt } from "@/lib/account/offer/launch";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { CopyVars, MailBlock } from "../../blocks/types";
import { firstLinesText, firstPageHref, offerLine, reportHref } from "../first-page";

const START = "mail.nurture.action" satisfies CopyKey;
const NOT_LIVE = "first-page.not-live" satisfies CopyKey;
const GUARANTEE = "ask.guarantee.short" satisfies CopyKey;

/** The lead's free page as mailed: its title and the page itself. */
export interface NotePage {
  readonly leadId: string;
  readonly title: string;
  readonly markdown: string;
}

/** UTC calendar days from the send day to the sale's last day, both counted: 13 Jan gives 3, 15 Jan gives 1. */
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

/** The price line, the Start and the guarantee, each once; `href` is where Start leads, the lead's report or its own free page. */
export function sellingBlocks(domain: string, at: Date, href = reportHref(domain, "#start")): MailBlock[] {
  const slots = offerSlots(at);
  const price = offerLine(at);
  return [
    // The end carries its hour: by the date alone a reader west of UTC would start after the price has gone.
    { ...price, vars: { ...price.vars, endsOn: copy("mail.deadline.endsAt", slots) } },
    // The report's own Start opens checkout with its scan: a link that started one would be opened by every link scanner.
    { block: "action", label: START, labelVars: { price: priceAt(at) }, href },
    { block: "paragraph", text: GUARANTEE, vars: slots },
  ];
}
