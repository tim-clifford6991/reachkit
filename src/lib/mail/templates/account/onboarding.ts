// SPEC §8, Onboarding mails — the two once-per-site notices after payment: setup done with what the first check found,
// then the address connected. Block lists only; each figure comes from a stored row, and an unmeasured one is left out, never 0.
import { measured, measuredZero } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { FactRow, ListRow, MailBlock } from "../../blocks/types";
import { formatMailDay } from "../../blocks/format";
import type { AccountMail } from "../magic-link";

const REACH_A_PERSON = "mail.account.reach_a_person" satisfies CopyKey;
const SETUP_SUBJECT = "mail.account.setup_done.subject" satisfies CopyKey;
const SETUP_PREHEADER = "mail.account.setup_done.preheader" satisfies CopyKey;
const SETUP_PREHEADER_FOUND = "mail.account.setup_done.preheader.found" satisfies CopyKey;
const SETUP_PREHEADER_FOUND_ONE = "mail.account.setup_done.preheader.found.one" satisfies CopyKey;
const ADDRESS_WAITING = "next-publish.address-waiting" satisfies CopyKey;
const HOMEPAGE_WAITING = "next-publish.homepage-waiting" satisfies CopyKey;
const SETUP_FOUND = "mail.account.setup_done.found" satisfies CopyKey;
const SETUP_PARTIAL = "mail.account.setup_done.partial" satisfies CopyKey;
const SETUP_MARKET = "mail.account.setup_done.market" satisfies CopyKey;
const SETUP_RIVALS = "mail.account.setup_done.rivals" satisfies CopyKey;
const SETUP_SEARCHES = "mail.account.setup_done.searches" satisfies CopyKey;
const SETUP_DAY = "mail.account.setup_done.day" satisfies CopyKey;
const SETUP_WEEK_NONE = "mail.account.setup_done.week_none" satisfies CopyKey;
const SETUP_ACTION = "mail.account.setup_done.action" satisfies CopyKey;
const SETUP_PILL = "mail.account.setup_done.pill" satisfies CopyKey;
const SETUP_HEADING = "mail.account.setup_done.heading" satisfies CopyKey;
const SETUP_HEADING_ONE = "mail.account.setup_done.one.heading" satisfies CopyKey;
const SETUP_HEADING_NONE = "mail.account.setup_done.none.heading" satisfies CopyKey;
const NEW_PAGE = "calendar.card.new-page" satisfies CopyKey;
const WEEK = "mail.weekly.next" satisfies CopyKey;
const WEEK_ITEM = "mail.weekly.next.item" satisfies CopyKey;
const CONNECTED_SUBJECT = "mail.account.connected.subject" satisfies CopyKey;
const CONNECTED_PREHEADER = "mail.account.connected.preheader" satisfies CopyKey;
const CONNECTED_PILL = "mail.account.connected.pill" satisfies CopyKey;
const CONNECTED_HEADING = "mail.account.connected.heading" satisfies CopyKey;
const CONNECTED_BODY = "mail.account.connected.body" satisfies CopyKey;
const CONNECTED_BODY_NO_DAY = "mail.account.connected.body_no_day" satisfies CopyKey;

export interface SetupDoneInput {
  readonly domain: string;
  /** The market the founder confirmed, or `null` where none is stored. */
  readonly market: string | null;
  /** The rivals the founder chose; `null` where unreadable. */
  readonly rivals: readonly string[] | null;
  /** Searches waiting to be written; `null` where the pass did not measure them. */
  readonly searches: number | null;
  /** Whether the first check ended without measuring everything. */
  readonly partial: boolean;
  /** Whether the website is connected; until then no page has a day. */
  readonly connected: boolean;
  /** Whether that website is the homepage we keep, which is ours to put live. */
  readonly homepage?: boolean;
  /** The committed week's dated pages, `YYYY-MM-DD`, and search. */
  readonly week: readonly { readonly date: string; readonly search: string }[];
  readonly planHref: string;
  readonly at: Date;
}

export function buildSetupDone(a: SetupDoneInput): AccountMail {
  const facts: FactRow[] = [];
  if (a.market !== null) facts.push({ label: SETUP_MARKET, value: a.market });
  if (a.rivals !== null && a.rivals.length > 0) facts.push({ label: SETUP_RIVALS, value: a.rivals.join(", ") });
  const rows: ListRow[] = a.week.map((page) => ({
    ...(a.connected ? { lead: { text: SETUP_DAY, vars: { day: formatMailDay(page.date) } } } : {}),
    label: WEEK_ITEM,
    vars: { search: page.search },
    pill: { text: NEW_PAGE },
  }));
  const heading: MailBlock =
    rows.length === 0
      ? { block: "heading", text: SETUP_HEADING_NONE }
      : rows.length === 1
        ? { block: "heading", text: SETUP_HEADING_ONE }
        : { block: "heading", text: SETUP_HEADING, vars: { n: rows.length } };
  const blocks: MailBlock[] = [
    { block: "pill", text: SETUP_PILL },
    heading,
    { block: "paragraph", text: SETUP_FOUND, vars: { domain: a.domain } },
    ...(a.partial ? [{ block: "paragraph", text: SETUP_PARTIAL, tone: "quiet" } satisfies MailBlock] : []),
    // Empty or unmeasured is left out or said here, not by the shell, whose whole-mail line speaks of a week.
    ...(facts.length === 0 ? [] : [{ block: "facts", items: facts } satisfies MailBlock]),
    ...(a.searches === null
      ? []
      : [{ block: "stat", label: SETUP_SEARCHES, value: a.searches === 0 ? measuredZero(0, a.at) : measured(a.searches, a.at), format: "integer" } satisfies MailBlock]),
    { block: "heading", level: 2, text: WEEK },
    rows.length === 0
      ? { block: "paragraph", text: SETUP_WEEK_NONE }
      : { block: "list", items: measured(rows, a.at), emptyLine: SETUP_WEEK_NONE },
    ...(a.connected || rows.length === 0 ? [] : [{ block: "notice", text: a.homepage ? HOMEPAGE_WAITING : ADDRESS_WAITING } satisfies MailBlock]),
    { block: "action", label: SETUP_ACTION, href: a.planHref },
    { block: "notice", text: REACH_A_PERSON },
  ];
  const found = a.searches ?? 0;
  return { subject: SETUP_SUBJECT, ...(found === 0 ? { preheader: SETUP_PREHEADER } : { preheader: found === 1 ? SETUP_PREHEADER_FOUND_ONE : SETUP_PREHEADER_FOUND, preheaderVars: { n: found } }), blocks };
}

/** The owner's line: where the pages go live, and from which day where the week holds one. */
export function buildConnected(a: { host: string; firstDay: string | null }): AccountMail {
  return {
    subject: CONNECTED_SUBJECT,
    preheader: CONNECTED_PREHEADER,
    blocks: [
      { block: "pill", text: CONNECTED_PILL },
      { block: "heading", text: CONNECTED_HEADING },
      a.firstDay === null
        ? { block: "paragraph", text: CONNECTED_BODY_NO_DAY, vars: { host: a.host } }
        : { block: "paragraph", text: CONNECTED_BODY, vars: { host: a.host, day: formatMailDay(a.firstDay) } },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}

const HOME_SUBJECT = "mail.homepage.subject" satisfies CopyKey;
const HOME_PREHEADER = "mail.homepage.preheader" satisfies CopyKey;
const HOME_PILL = "mail.homepage.pill" satisfies CopyKey;
const HOME_HEADING = "mail.homepage.heading" satisfies CopyKey;
const HOME_BODY = "mail.homepage.body" satisfies CopyKey;
const HOME_NEXT = "mail.homepage.next" satisfies CopyKey;
const HOME_NEXT_NO_DAY = "mail.homepage.next.no_day" satisfies CopyKey;
const HOME_ACTION = "mail.homepage.action" satisfies CopyKey;
const HOME_CHANGE = "mail.homepage.change" satisfies CopyKey;

/** The same news for a business whose homepage we keep: its page is there to see, and where to change it. */
export function buildHomepageLive(a: { host: string; firstDay: string | null; businessHref: string }): AccountMail {
  return {
    subject: HOME_SUBJECT,
    preheader: HOME_PREHEADER,
    preheaderVars: { host: a.host },
    blocks: [
      { block: "pill", text: HOME_PILL },
      { block: "heading", text: HOME_HEADING },
      { block: "paragraph", text: HOME_BODY, vars: { host: a.host } },
      a.firstDay === null ? { block: "paragraph", text: HOME_NEXT_NO_DAY } : { block: "paragraph", text: HOME_NEXT, vars: { day: formatMailDay(a.firstDay) } },
      { block: "action", label: HOME_ACTION, href: `https://${a.host}/` },
      { block: "action", label: HOME_CHANGE, href: a.businessHref, variant: "secondary" },
      { block: "notice", text: REACH_A_PERSON },
    ],
  };
}
