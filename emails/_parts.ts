// emails/_parts.ts — the parts no product mail uses yet, in one mail, so a designer can read them before a template does.
// The block list is a literal through the one composer; the offer's figures are `launch.ts`'s at `AT`, inside the launch.
// Every sentence is an existing key and every domain an `.example` one.
import "./_env";
import { offerSlots } from "../src/lib/account/offer/launch";
import { measured } from "../src/lib/measure/measured";
import type { MailBlock } from "../src/lib/mail/blocks/types";

const AT = new Date("2026-12-10T09:00:00.000Z");
/** One reading of the offer, so the subject and the price block state the same figures. */
const SLOTS = offerSlots(AT);
const SITE = "https://lonestar-plumbing.example";

const BLOCKS: readonly MailBlock[] = [
  { block: "offerBand", at: AT },
  { block: "pill", text: "calendar.day.written" },
  {
    block: "stats",
    shape: "tiles",
    items: [
      { label: "overview.tile.pages.name", value: measured(9, AT), format: "integer" },
      { label: "overview.tile.google.name", value: measured(12, AT), format: "integer" },
      { label: "overview.tile.visits.name", value: measured(4400, AT), format: "integer" },
    ],
  },
  {
    block: "list",
    items: measured(
      [
        { label: "mail.weekly.next.item", vars: { search: "emergency plumber austin" }, pill: { text: "stage.status.done" } },
        { label: "mail.weekly.next.item", vars: { search: "water heater repair cost" }, pill: { text: "stage.status.next" } },
      ],
      AT
    ),
    emptyLine: "mail.weekly.next.exhausted",
  },
  {
    block: "pageBody",
    pageTitle: "Emergency plumber in Austin",
    written: true,
    markdown: "A burst pipe at night needs a plumber who answers.\n\nWhat a call-out costs, how fast we arrive, and what to do first.",
    address: `${SITE}/emergency-plumber-austin`,
    badge: "calendar.day.written",
    lang: "en",
  },
  { block: "priceBlock", at: AT, action: { label: "offer.start.priced", labelVars: SLOTS, href: "https://reachkit.example/scan/lonestar-plumbing.example#start" } },
];

/** The parts mail, composed and rendered exactly as a send would be. */
export async function composeParts() {
  const { composeMailParts } = await import("../src/lib/mail/shell/compose");
  const { renderMailHtml } = await import("../src/lib/mail/shell/render");
  const parts = composeMailParts({ kind: "nurture", subject: "mail.deadline.open.subject", subjectVars: SLOTS, blocks: BLOCKS });
  return { ...parts, html: await renderMailHtml(parts.document) };
}
