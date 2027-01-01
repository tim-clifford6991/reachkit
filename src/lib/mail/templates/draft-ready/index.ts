// BUILD §12 · SPEC §8 — the `draft-ready` mail, as a block list only: headline, goes-live line, the
// page in its frame, the searches a month, the fact rows, *Read or Edit This Page* and *Stop this
// page*. It lays out the telling `tellingFor` chose; choosing here would copy its rule.
// `not_yet_tellable` is refused upstream. This file mints no stop link and never renders an empty
// token: a page with no window left has none. The model-written title travels only in `pageBody`,
// beside its `GeneratedText` label; `subject` and the headline are `CopyKey`s, so a title cannot
// reach either. The why-data is §7's stored evidence, never re-measured. A `fix` page has none and
// is never drafted into review (§9), so none is stated.
import type { CopyKey } from "@/lib/presentation/copy";
import { HELD_COPY_KEY, type SiteHold } from "@/lib/presentation/stopped";
import type { Measured } from "@/lib/measure/measured";
import type { GuideView } from "@/lib/publish/destinations/hosted/dns-guide";
import type { Telling } from "@/lib/publish/publishable";
import type { CopyVars, FactRow, MailBlock } from "../../blocks/types";
import { recordBlocks } from "../record";

const SUBJECT = "mail.draftReady.subject" satisfies CopyKey;
const UPDATE_SUBJECT = "mail.draftReady.update.subject" satisfies CopyKey;
const UPDATE_HEADING = "mail.draftReady.update.heading" satisfies CopyKey;
const UPDATE_STOP_NOTE = "mail.draftReady.update.stopNote" satisfies CopyKey;
const AGAIN = "mail.draftReady.again" satisfies CopyKey;
const FIRST_SUBJECT = "mail.draftReady.first.subject" satisfies CopyKey;
const WAITING_SUBJECT = "mail.draftReady.waiting.subject" satisfies CopyKey;
const FIRST_WAITING_SUBJECT = "mail.draftReady.first.waiting.subject" satisfies CopyKey;
const READ_SUBJECT = "mail.draftReady.read.subject" satisfies CopyKey;
const READ_HEADING = "mail.draftReady.read.heading" satisfies CopyKey;
const READ_WHEN = "mail.draftReady.read.when" satisfies CopyKey;
const PREHEADER = "mail.draftReady.preheader.when" satisfies CopyKey;
const WAITING_PREHEADER = "mail.draftReady.waiting.preheader" satisfies CopyKey;
const ADDRESS_NOT_CONNECTED_NO_RECORD = "mail.draftReady.dest.addressNotConnected.noRecord" satisfies CopyKey;
const SECURING = "publish.destination.line.hosted-securing" satisfies CopyKey;
const HEADING = "mail.draftReady.heading" satisfies CopyKey;
const FIRST_HEADING = "mail.draftReady.first.heading" satisfies CopyKey;
const WAITING_HEADING = "mail.draftReady.waiting.heading" satisfies CopyKey;
const FIRST_WAITING_HEADING = "mail.draftReady.first.waiting.heading" satisfies CopyKey;
const CONNECTED = "mail.draftReady.connected" satisfies CopyKey;
const FOUND = "mail.draftReady.first.found" satisfies CopyKey;
const FOUND_ONE = "mail.draftReady.first.found.one" satisfies CopyKey;
const NEEDS_YOU = "calendar.stage.needs-you" satisfies CopyKey;
const SCHEDULED = "calendar.stage.scheduled" satisfies CopyKey;
const NOT_LIVE = "first-page.not-live" satisfies CopyKey;
const UNTIMED = "publish.veto.ask.do-nothing" satisfies CopyKey;
const REASON = "mail.reason.draftReady" satisfies CopyKey;
const STOP_ACTION = "publish.veto.ask.action" satisfies CopyKey;
const READ_ACTION = "mail.draftReady.readAction" satisfies CopyKey;
const STOP_NOTE = "mail.draftReady.stopNote" satisfies CopyKey;
const WHY_VOLUME = "mail.draftReady.why.volume" satisfies CopyKey;
// The board's four row labels.
const FACT_SEARCH = "mail.draftReady.fact.search" satisfies CopyKey;
const FACT_ANSWERED = "mail.draftReady.fact.answeredBy" satisfies CopyKey;
const FACT_CHANCES = "mail.draftReady.fact.chances" satisfies CopyKey;
const FACT_WRITTEN_FROM = "mail.draftReady.fact.writtenFrom" satisfies CopyKey;

/** The page's model-written title and its body, together, since the title's label is the block's own. */
export interface DraftReadyPage {
  readonly title: string;
  readonly markdown: string;
}

/** §7's stored evidence as §12's why-data; an unmeasured `volume` omits its row, never prints 0. */
export interface DraftReadyWhy {
  readonly query: string;
  readonly volume: Measured<number>;
  /** SPEC §8's other three fact rows, written by the caller; a row the evidence lacks is absent. */
  readonly answeredBy?: string;
  readonly chances?: string;
  readonly writtenFrom?: string;
}

export interface DraftReadyMail {
  /** UI-SPEC S20's footer line: why this mail arrived. */
  readonly reason?: CopyKey;
  readonly subject: CopyKey;
  readonly preheader: CopyKey;
  readonly preheaderVars?: CopyVars;
  readonly blocks: readonly MailBlock[];
}

/** Every telling arm but the one with no moment, narrowed by type so the occasion module's refusal need not be trusted. */
export type TellableTelling = Exclude<Telling, { kind: "not_yet_tellable" }>;

/** The `draft-ready` mail for one telling. `publishesAt` is written by the caller in the customer's
 * zone. `stopHref` is the veto route's absolute address: absent where no window is left, so a stop
 * is never offered that cannot be kept. */
export function buildDraftReady(a: {
  telling: TellableTelling;
  /** The customer's first page, which the mail calls by that name. */
  first?: boolean;
  /** It is a new version of a page already live. */
  update?: boolean;
  /** That version is the page on new research, so the mail says why it was written. */
  again?: boolean;
  /** That first page is the free one its buyer read before paying, so its news is the go-live time. */
  readBefore?: boolean;
  /** The website was connected since the last mail, so this one says it first. */
  connected?: boolean;
  /** What the first check found, where no mail has said it. */
  found?: { readonly domain: string; readonly n: number } | null;
  publishesAt?: string;
  /** What holds the site's pages, so no moment is named. */
  held?: SiteHold | null;
  /** An earlier page is overdue, so this one has no moment to name. */
  untimed?: boolean;
  stopHref?: string;
  /** Absent only without a title, which a page in review always has. */
  page?: DraftReadyPage;
  /** §7's stored evidence; absent for a `fix` page, which cannot reach this mail. */
  why?: DraftReadyWhy;
  /** SPEC §8: the page's address in the app, so *Read or Edit This Page* is a deep link; absent leaves the button off. */
  readHref?: string;
  /** On the not-connected arm: the record is right and we are making the address secure, so nothing is asked. */
  securing?: boolean;
  /** Only on the not-connected arm, and only where the host has a record. */
  record?: GuideView;
}): DraftReadyMail {
  const blocks: MailBlock[] = [];
  // No page goes live before the site is connected, so no moment is named.
  const waitsForAddress = a.telling.destination !== null;
  // The destination notice below says its own hold.
  const held = a.held == null || (waitsForAddress && a.held === "address_waiting") ? null : HELD_COPY_KEY[a.held];

  // Said only with a moment to name.
  const dated = a.first === true && a.readBefore === true && !waitsForAddress && held === null && a.untimed !== true;

  // A page waiting on the site is the customer's turn; otherwise the headline says the page is ready.
  if (waitsForAddress && a.securing !== true) blocks.push({ block: "pill", text: NEEDS_YOU });
  blocks.push({ block: "heading", text: waitsForAddress ? (a.first === true ? FIRST_WAITING_HEADING : WAITING_HEADING) : dated ? READ_HEADING : a.first === true ? FIRST_HEADING : a.update === true ? UPDATE_HEADING : HEADING });
  if (a.again === true) blocks.push({ block: "paragraph", text: AGAIN });
  if (a.connected === true) blocks.push({ block: "paragraph", text: CONNECTED });

  // §12's "publishes tomorrow 09:00 unless you say no", either form; no arm asks for an approval. The moment is said here once.
  if (held !== null) blocks.push({ block: "notice", text: held });
  else if (!waitsForAddress) {
    if (a.untimed === true) blocks.push({ block: "paragraph", text: UNTIMED });
    else blocks.push({ block: "paragraph", text: dated ? READ_WHEN : a.telling.copy, vars: { publishesAt: a.publishesAt ?? "" } });
  }

  if (a.found != null) blocks.push({ block: "paragraph", text: a.found.n === 1 ? FOUND_ONE : FOUND, vars: { domain: a.found.domain, n: a.found.n } });

  // The page in its frame, its title linked to the page in the app; no address until it has one.
  if (a.page !== undefined) {
    blocks.push({
      block: "pageBody",
      pageTitle: a.page.title,
      written: true,
      markdown: a.page.markdown,
      badge: waitsForAddress || held !== null ? NOT_LIVE : SCHEDULED,
      ...(a.readHref === undefined ? {} : { pageHref: a.readHref }),
    });
  }

  // The destination clause, as a `notice` beside the telling: a condition of their own site, which changes nothing the telling says.
  if (a.securing === true) blocks.push({ block: "notice", text: SECURING });
  else if (a.telling.destination !== null) {
    // With no record to show, the sentence says where it is.
    const { record } = a;
    blocks.push({
      block: "notice",
      text: record === undefined ? ADDRESS_NOT_CONNECTED_NO_RECORD : a.telling.destination.copy,
      vars: { site: a.telling.destination.site },
    });
    if (record !== undefined) blocks.push(...recordBlocks(record));
  }

  // The searches a month, then §7's stored evidence, never re-measured; each row only where the evidence has it.
  if (a.why !== undefined) {
    blocks.push({ block: "hero", label: WHY_VOLUME, value: a.why.volume, format: "perMonth" });
    const facts: FactRow[] = [{ label: FACT_SEARCH, value: a.why.query }];
    if (a.why.answeredBy !== undefined) facts.push({ label: FACT_ANSWERED, value: a.why.answeredBy });
    if (a.why.chances !== undefined) facts.push({ label: FACT_CHANCES, value: a.why.chances });
    if (a.why.writtenFrom !== undefined) {
      facts.push({ label: FACT_WRITTEN_FROM, value: a.why.writtenFrom });
    }
    blocks.push({ block: "facts", items: facts });
  }

  // The two buttons in board order: the one most wanted, then the stop.
  if (a.readHref !== undefined) {
    blocks.push({ block: "action", label: READ_ACTION, href: a.readHref, variant: "primary" });
  }

  // "one veto link" — one, where there is time left to stop the page.
  if (a.stopHref !== undefined) {
    blocks.push({
      block: "action",
      label: STOP_ACTION,
      href: a.stopHref,
      // Always a text link: stopping is never the thing a reader is asked to do first.
      variant: "secondary",
    });
    // The stop link needs no session until the page is live, said beside its button.
    blocks.push({ block: "notice", text: a.update === true ? UPDATE_STOP_NOTE : STOP_NOTE });
  }

  const said = held !== null ? held : a.securing === true ? SECURING : waitsForAddress ? WAITING_PREHEADER : a.untimed === true ? UNTIMED : null;
  return {
    subject: waitsForAddress ? (a.first === true ? FIRST_WAITING_SUBJECT : WAITING_SUBJECT) : dated ? READ_SUBJECT : a.first === true ? FIRST_SUBJECT : a.update === true ? UPDATE_SUBJECT : SUBJECT,
    ...(said === null ? { preheader: PREHEADER, preheaderVars: { publishesAt: a.publishesAt ?? "" } } : { preheader: said }),
    reason: REASON,
    blocks,
  };
}
