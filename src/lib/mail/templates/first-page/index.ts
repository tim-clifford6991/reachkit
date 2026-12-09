// BUILD §4.2 — the page a founder traded their address for, as a block list only (ADR-040): its first lines and one button to it at its
// own link; an unmeasured volume or rival drops its fact, never prints 0.
// Read ADR-041 before removing the opt-out: `stoppable: false` keeps suppression off the send, but REQ-010 c11 puts the opt-out in "any of
// these emails", so `optOut` is a required field and a lead mail without one is unrepresentable.
import { launchState, offerSlots, priceAt } from "@/lib/account/offer/launch";
import { env } from "@/lib/config/env";
import type { Measured } from "@/lib/measure/measured";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { firstLinesOf } from "@/lib/presentation/first-lines";
import { formatStat } from "../../blocks/format";
import type { CopyVars, FactRow, MailBlock } from "../../blocks/types";
import type { OptOutControl } from "../../shell/compose";
import { optOutTokenFor } from "../../leads/optout";

// Keys hoisted and checked by `satisfies CopyKey`, so the string-literal sweep never reads a key field as a written sentence.
const SUBJECT = "mail.firstPage.subject" satisfies CopyKey;
const PREHEADER = "mail.firstPage.preheader" satisfies CopyKey;
const TARGET_SEARCH = "mail.firstPage.target_search" satisfies CopyKey;
const FIRST_OF_N = "mail.firstPage.first_of_n" satisfies CopyKey;
const HEADING = "mail.firstPage.heading" satisfies CopyKey;
const LEAD = "mail.firstPage.lead" satisfies CopyKey;
const ANSWERED_BY = "mail.draftReady.fact.answeredBy" satisfies CopyKey;
const CAPTION = "mail.firstPage.caption" satisfies CopyKey;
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

/** The set's row: the search and its measured monthly volume, written by `formatStat`. */
function searchValue(a: { targetQuery: string; volume: Measured<number> }): string {
  if (a.volume.kind === "unmeasured") return a.targetQuery;
  return `${a.targetQuery} · ${formatStat(a.volume, "perMonth")}`;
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

/** One Start to the reader's own report, whose Start opens checkout, with the guarantee under it as the offer card says it. */
export function startBlocks(domain: string, at: Date): MailBlock[] {
  return [
    { block: "action", label: START, labelVars: { price: priceAt(at) }, href: reportHref(domain, "#start") },
    { block: "paragraph", text: GUARANTEE, vars: offerSlots(at) },
    { block: "paragraph", text: GUARANTEE_LINE },
  ];
}

/** The page's own address on the app host, absolute: an inbox resolves no relative path. */
export function firstPageHref(leadId: string): string {
  return new URL(`/first-page/${leadId}`, env.NEXT_PUBLIC_APP_URL).toString();
}

/** The card's first lines as one string, a cited address in the card's own words. */
function firstLinesText(markdown: string): string {
  return firstLinesOf(markdown)
    .map((line) => (line.kind === "text" ? line.text : ` ${copy("free-page.source", { source: line.source })} `))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function buildFirstPage(a: {
  leadId: string;
  email: string;
  domain: string;
  pageTitle: string;
  markdown: string;
  targetQuery: string;
  volume: Measured<number>;
  rival: Measured<string>;
  pagesFound: number;
  /** When it is sent, which decides the price it offers. */
  at?: Date;
}): LeadMail {
  const at = a.at ?? new Date();
  const facts: FactRow[] = [{ label: TARGET_SEARCH, value: searchValue(a) }];
  if (a.rival.kind === "measured") facts.push({ label: ANSWERED_BY, value: a.rival.value });
  return {
    subject: SUBJECT,
    subjectVars: { domain: a.domain },
    preheader: PREHEADER,
    reason: REASON,
    blocks: [
      // S20 heads the mail with the page's own title: the page is what the reader came for.
      { block: "heading", text: HEADING, vars: { title: a.pageTitle } },
      { block: "paragraph", text: LEAD, vars: { domain: a.domain } },
      // A fact row cannot say "unmeasured", so an unmeasured volume leaves the search alone and an unread rival leaves its row out (§12).
      { block: "facts", items: facts },
      // The opening only, the report card's own cut; `written: true` carries the generated-text label with it.
      { block: "pageBody", pageTitle: a.pageTitle, written: true, markdown: firstLinesText(a.markdown) },
      { block: "paragraph", text: CAPTION },
      // Outlined, so Start stays the mail's one solid button.
      { block: "action", label: BUTTON, href: firstPageHref(a.leadId), variant: "secondary" },
      a.pagesFound > 1 ? { block: "paragraph", text: FIRST_OF_N, vars: { pagesFound: a.pagesFound } } : { block: "paragraph", text: FIRST_OF_ONE },
      offerLine(at),
      ...startBlocks(a.domain, at),
    ],
    optOut: optOutControlFor(a.email),
  };
}
