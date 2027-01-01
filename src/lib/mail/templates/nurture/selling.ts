// The parts every selling note shares: the price once, the one Start, the guarantee under it.
// Every figure is `launch.ts`'s at send; after the sale the price is the plain one and nothing names a deadline.
import { launchState, offerSlots, priceAt } from "@/lib/account/offer/launch";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { CopyVars, MailBlock } from "../../blocks/types";
import { offerLine, reportHref } from "../first-page";

const START = "mail.nurture.action" satisfies CopyKey;
const GUARANTEE = "ask.guarantee.short" satisfies CopyKey;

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

/** The price line, the Start and the guarantee, each once; `href` is where Start leads, the lead's report or its own free page. */
export function sellingBlocks(domain: string, at: Date, href = reportHref(domain, "#start")): MailBlock[] {
  return [
    offerLine(at),
    // The report's own Start opens checkout with its scan: a link that started one would be opened by every link scanner.
    { block: "action", label: START, labelVars: { price: priceAt(at) }, href },
    { block: "paragraph", text: GUARANTEE, vars: offerSlots(at) },
  ];
}
