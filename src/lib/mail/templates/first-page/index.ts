// BUILD §4.2 — the page a founder traded their address for, as a block list only (ADR-040): the page in a frame with where each part came
// from, the counts stored when it was written, and Start as the one solid button; a count not stored draws no chip, never 0.
// Read ADR-041 before removing the opt-out: `stoppable: false` keeps suppression off the send, but REQ-010 c11 puts the opt-out in "any of
// these emails", so `optOut` is a required field and a lead mail without one is unrepresentable.
import { launchState, offerSlots, priceAt } from "@/lib/account/offer/launch";
import { env } from "@/lib/config/env";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { firstLinesOf } from "@/lib/presentation/first-lines";
import { freePageNotes } from "@/lib/presentation/free-page-notes";
import { inlineText, parseMarkdown } from "@/lib/publish/render/markdown";
import type { FreePageSection } from "@/lib/scan/report";
import type { CopyVars, MailBlock, StatRow } from "../../blocks/types";
import type { OptOutControl } from "../../shell/compose";
import { optOutTokenFor } from "../../leads/optout";

// Keys hoisted and checked by `satisfies CopyKey`, so the string-literal sweep never reads a key field as a written sentence.
const SUBJECT = "mail.firstPage.subject" satisfies CopyKey;
const PREHEADER = "mail.firstPage.preheader" satisfies CopyKey;
const PREHEADER_COUNTED = "mail.firstPage.preheader.counted" satisfies CopyKey;
const FIRST_OF_N = "mail.firstPage.first_of_n" satisfies CopyKey;
const PILL = "free-page.badge" satisfies CopyKey;
const HEADING = "first-page.title" satisfies CopyKey;
const LEAD = "mail.firstPage.lead" satisfies CopyKey;
const NOT_LIVE = "first-page.not-live" satisfies CopyKey;
const SOURCE = "free-page.source" satisfies CopyKey;
const BUTTON = "mail.firstPage.button" satisfies CopyKey;
const FIRST_OF_ONE = "mail.firstPage.first_of_n.one" satisfies CopyKey;
const REASON = "mail.reason.firstPage" satisfies CopyKey;
const START = "mail.nurture.action" satisfies CopyKey;
const PRICE = "mail.offer.price" satisfies CopyKey;
const PRICE_PLAIN = "mail.offer.plain" satisfies CopyKey;
const GUARANTEE = "offer.guarantee.title" satisfies CopyKey;
const GUARANTEE_LINE = "offer.guarantee.line" satisfies CopyKey;

export interface LeadMail {
  readonly subject: CopyKey;
  readonly subjectVars?: Readonly<Record<string, string>>;
  /** The inbox line after the subject; absent only where its sentence waits on review. */
  readonly preheader?: CopyKey;
  readonly preheaderVars?: CopyVars;
  readonly blocks: readonly MailBlock[];
  /** UI-SPEC S20's footer line: why this mail arrived. */
  readonly reason?: CopyKey;
  readonly optOut: OptOutControl;
}

/** The public `/opt-out/{token}` page, absolute from the boot-validated binding: an inbox resolves no relative path. */
export function optOutHref(email: string): string {
  return new URL(`/opt-out/${optOutTokenFor(email)}`, env.NEXT_PUBLIC_APP_URL).toString();
}

/** The same stop as the RFC 8058 address a mail client POSTs to; its own address, since Next cannot serve a page and a handler from one segment. */
export function oneClickOptOutHref(email: string): string {
  return new URL(`/api/opt-out/${optOutTokenFor(email)}`, env.NEXT_PUBLIC_APP_URL).toString();
}

export function optOutControlFor(email: string): OptOutControl {
  // `mechanism` keeps ADR-042's address-wide opt-out and kind-scoped unsubscribe apart in front of the reader.
  return {
    href: optOutHref(email),
    oneClickHref: oneClickOptOutHref(email),
    mechanism: "opt-out",
  };
}

/** The reader's own report, absolute: an inbox resolves no relative path. */
export function reportHref(domain: string, hash = ""): string {
  return new URL(`/scan/${encodeURIComponent(domain)}${hash}`, env.NEXT_PUBLIC_APP_URL).toString();
}

/** The day's price as its own line: the sale's price and its end while one runs, the list price after. */
export function offerLine(at: Date): { block: "paragraph"; text: CopyKey; vars: CopyVars } {
  if (launchState(at).arm === "after") return { block: "paragraph", text: PRICE_PLAIN, vars: { price: priceAt(at) } };
  return { block: "paragraph", text: PRICE, vars: offerSlots(at) };
}

/** The guarantee under a Start, by the offer card's one name and one line. */
export function guaranteeBlocks(at: Date): MailBlock[] {
  return [
    { block: "paragraph", text: GUARANTEE, vars: offerSlots(at) },
    { block: "paragraph", text: GUARANTEE_LINE },
  ];
}

/** One Start to the reader's own report, whose Start opens checkout, with the guarantee under it. */
export function startBlocks(domain: string, at: Date): MailBlock[] {
  return [{ block: "action", label: START, labelVars: { price: priceAt(at) }, href: reportHref(domain, "#start") }, ...guaranteeBlocks(at)];
}

/** The page's own address on the app host, absolute: an inbox resolves no relative path. */
export function firstPageHref(leadId: string): string {
  return new URL(`/first-page/${leadId}`, env.NEXT_PUBLIC_APP_URL).toString();
}

/** The card's first lines as one string, a cited address in the card's own words. */
export function firstLinesText(markdown: string): string {
  return firstLinesOf(markdown)
    .map((line) => (line.kind === "text" ? line.text : ` ${copy("free-page.source", { source: line.source })} `))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** How many section headings the frame shows with their notes: a preview, not the page. */
const NOTED_SECTIONS = 2;

/** The opening's note and up to two sections' notes, as `/first-page/{leadId}` draws them; none where the page cannot pair them. */
function notesOf(section: FreePageSection | null, markdown: string): NonNullable<Extract<MailBlock, { block: "pageBody" }>["notes"]> {
  const headings = parseMarkdown(markdown).flatMap((block) => (block.kind === "heading" && block.level === 2 ? [inlineText(block.children)] : []));
  const notes = freePageNotes(section, headings);
  if (notes === null) return [];
  return [null, ...headings.slice(0, NOTED_SECTIONS)].map((heading) => ({
    heading,
    lines: notes(heading).map((line) => (line.kind === "line" ? { text: line.text, ...(line.vars === undefined ? {} : { vars: line.vars }) } : { text: SOURCE, vars: { source: line.address } })),
  }));
}

/** Each stored count's chip label, plural then singular. */
const COUNT_LABELS = {
  pagesRead: ["mail.firstPage.count.pages", "mail.firstPage.count.pages.one"],
  searchesChecked: ["mail.firstPage.count.searches", "mail.firstPage.count.searches.one"],
  factsUsed: ["mail.firstPage.count.facts", "mail.firstPage.count.facts.one"],
} as const satisfies Record<keyof NonNullable<FreePageSection["counts"]>, readonly [CopyKey, CopyKey]>;
const COUNTED = ["pagesRead", "searchesChecked", "factsUsed"] as const;

/** One stored count as a chip, its label singular at 1; a page written before the counts were kept, or a count of 0, draws none. */
function countChip(n: number | undefined, label: CopyKey, one: CopyKey, at: Date): StatRow | null {
  if (n === undefined || n <= 0) return null;
  return { label: n === 1 ? one : label, value: { kind: "measured", value: n, at }, format: "integer" };
}

export function buildFirstPage(a: {
  leadId: string;
  email: string;
  domain: string;
  pageTitle: string;
  markdown: string;
  /** The card stored with the page: its notes and counts, or `null` where none was kept. */
  section: FreePageSection | null;
  pagesFound: number;
  /** When it is sent, which decides the price it offers. */
  at?: Date;
}): LeadMail {
  const at = a.at ?? new Date();
  const counts = a.section?.counts;
  const read = counts !== undefined && counts.pagesRead > 1;
  const chips = COUNTED.map((count) => countChip(counts?.[count], COUNT_LABELS[count][0], COUNT_LABELS[count][1], at)).filter((chip) => chip !== null);
  return {
    subject: SUBJECT,
    subjectVars: { domain: a.domain },
    preheader: read ? PREHEADER_COUNTED : PREHEADER,
    ...(read ? { preheaderVars: { pagesRead: counts.pagesRead } } : {}),
    reason: REASON,
    blocks: [
      { block: "pill", text: PILL },
      { block: "heading", level: 1, text: HEADING },
      { block: "paragraph", text: LEAD, vars: { domain: a.domain } },
      // The opening only, the report card's own cut; `written: true` carries the generated-text label. No address: a lead's page has none of its own.
      {
        block: "pageBody",
        pageTitle: a.pageTitle,
        written: true,
        markdown: firstLinesText(a.markdown),
        badge: NOT_LIVE,
        pageHref: firstPageHref(a.leadId),
        notes: notesOf(a.section, a.markdown),
      },
      // A chip left out leaves no cell, and no chip leaves no block.
      ...(chips.length === 0 ? [] : [{ block: "stats", shape: "tiles", items: chips } as const]),
      // A bordered text link, so Start stays the mail's one solid button.
      { block: "action", label: BUTTON, href: firstPageHref(a.leadId), variant: "secondary" },
      a.pagesFound > 1 ? { block: "paragraph", text: FIRST_OF_N, vars: { pagesFound: a.pagesFound } } : { block: "paragraph", text: FIRST_OF_ONE },
      offerLine(at),
      ...startBlocks(a.domain, at),
    ],
    optOut: optOutControlFor(a.email),
  };
}
