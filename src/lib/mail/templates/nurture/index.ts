// BUILD §4.2 — at most three touches a domain per address, at 24h, 72h and 168h, stopping on conversion or opt-out.
// Each touch's subject and line are indexed by a touch-number type with no fourth entry, so a fourth touch does not compile.
// The one lead kind registered `stoppable: 'opt-out'`: the address-wide suppression store exists to stop this mail.
// Each note gives one reason from the lead's own report; a reason whose data was not read is never drawn, and the touch tries the next.
import { WEEK_PLAN } from "@/lib/config/constants";
import { phaseAt } from "@/lib/account/offer/launch";
import { measured, measuredZero } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, ListRow, MailBlock } from "../../blocks/types";
import { optOutControlFor, type LeadMail } from "../first-page";
import { noteVars, pageFrame, sellingBlocks, type NotePage } from "./selling";

const REASON = "mail.reason.nurture" satisfies CopyKey;
const ROW = "mail.weekly.next.item" satisfies CopyKey;
const VOLUME = "calendar.card.volume" satisfies CopyKey;
const WRITTEN = "calendar.day.written" satisfies CopyKey;
const WE_WRITE = "mail.note.row.weWrite" satisfies CopyKey;
const LAST = "mail.note.last" satisfies CopyKey;
const PAGE_HEADING = "mail.note.page.heading" satisfies CopyKey;
const PAGE_REASON = "mail.note.page.reason" satisfies CopyKey;
const PAGE_UNMEASURED = "mail.note.page.reason.unmeasured" satisfies CopyKey;
const PAGE_AFTER = "mail.note.page.after" satisfies CopyKey;
const RIVAL_HEADING = "mail.note.rival.heading" satisfies CopyKey;
const RIVAL_AFTER = "mail.note.rival.after" satisfies CopyKey;
const MISSING_HEADING = "mail.note.missing.heading" satisfies CopyKey;
const MISSING_BODY = "mail.note.missing.body" satisfies CopyKey;
const MISSING_AFTER = "mail.note.missing.after" satisfies CopyKey;
const MORE = "first-page.note.more" satisfies CopyKey;
const MORE_ONE = "first-page.note.more.one" satisfies CopyKey;
const CHECKOUT_TITLE = "mail.nurture.reason.checkout.title" satisfies CopyKey;
const CHECKOUT_LINE = "mail.nurture.reason.checkout.line" satisfies CopyKey;
const CHECKOUT_PAGE = "mail.nurture.reason.checkout.page" satisfies CopyKey;
const CHECKOUT_REPLY = "mail.nurture.reason.checkout.reply" satisfies CopyKey;
const CHECKOUT_SUBJECT = "mail.nurture.subject.checkout" satisfies CopyKey;
const CHECKOUT_SUBJECT_LAST = "mail.nurture.subject.checkout.last" satisfies CopyKey;
const CHECKOUT_PREHEADER = "mail.nurture.preheader.checkout" satisfies CopyKey;
const CHECKOUT_PREHEADER_LAST = "mail.nurture.preheader.checkout.last" satisfies CopyKey;
const FOUNDER_CHECKOUT = "mail.founder.checkout" satisfies CopyKey;
const FOUNDER = "mail.founder.nurture3" satisfies CopyKey;
/** The rows a note lists before it counts the rest. */
const ROWS = 4;

/** 1, 2 or 3 — REQ-010 c9's "at most three", stated as a type. */
export type NurtureTouch = 1 | 2 | 3;

/** What a note may say from the lead's own report and page at send; each part `null` or empty where it was not read. */
export interface NoteFacts {
  /** The touches, up to this one, that led with a Checkout from this report opened and not paid; each in place of its own reason. */
  readonly checkout?: readonly NurtureTouch[];
  /** The free page this lead was mailed and the search it answers, with its monthly volume where measured. */
  readonly page: (NotePage & { readonly search: string; readonly volume: number | null }) | null;
  /** The competitor Google's AI answers link most, and the answers that mention the site, of those answered. */
  readonly rival: { readonly domain: string; readonly links: number; readonly mentions: number; readonly of: number } | null;
  /** The report's missing searches in its own order, the free page's first; fewer than two is none. */
  readonly missing: readonly { readonly search: string; readonly volume: number | null; readonly written: boolean }[];
}

export const NO_FACTS: NoteFacts = { page: null, rival: null, missing: [] };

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

/** The fallback arm: today's line under the subject as a headline, where no reason's data was read. */
const FALLBACK: readonly [readonly [CopyKey, CopyKey], readonly [CopyKey, CopyKey], readonly [CopyKey, CopyKey]] = [
  ["mail.nurture.heading.1", "mail.nurture.body.1"],
  ["mail.nurture.heading.2", "mail.nurture.body.2"],
  ["mail.nurture.heading.3", "mail.nurture.body.3"],
];

const formatted = (n: number): string => n.toLocaleString("en-US");
const of = (n: number, total: number, at: Date) => ({ value: n === 0 ? measuredZero(0, at) : measured(n, at), format: "integer" as const, note: { text: "report.count.of" as const, vars: { total: String(total) } }, of: total });

/** Each reason's blocks, or `null` where its data was not read. A new reason is one entry here and one place in `TRIED`. */
const REASONS = {
  page: (facts: NoteFacts, vars: CopyVars): MailBlock[] | null => {
    const page = facts.page;
    if (page === null) return null;
    const volume = page.volume === null || page.volume <= 0 ? null : formatted(page.volume);
    return [
      { block: "heading", level: 1, text: PAGE_HEADING, vars },
      volume === null
        ? { block: "paragraph", text: PAGE_UNMEASURED, vars: { ...vars, search: page.search } }
        : { block: "paragraph", text: PAGE_REASON, vars: { ...vars, search: page.search, volume } },
      pageFrame(page),
      { block: "paragraph", text: PAGE_AFTER, vars },
    ];
  },
  rival: (facts: NoteFacts, vars: CopyVars, at: Date): MailBlock[] | null => {
    const rival = facts.rival;
    if (rival === null) return null;
    return [
      { block: "heading", level: 1, text: RIVAL_HEADING, vars: { ...vars, competitor: rival.domain } },
      {
        block: "stats",
        shape: "bars",
        items: [
          { label: "report.count.rival", labelVars: { competitor: rival.domain }, ...of(rival.links, rival.of, at) },
          { label: "report.count.ai", ...of(rival.mentions, rival.of, at) },
        ],
      },
      { block: "paragraph", text: RIVAL_AFTER, vars },
    ];
  },
  missing: (facts: NoteFacts, vars: CopyVars, at: Date): MailBlock[] | null => {
    if (facts.missing.length < 2) return null;
    const rows: ListRow[] = facts.missing.slice(0, ROWS).map((row) => ({
      label: ROW,
      vars: { search: row.search },
      pill: { text: row.written ? WRITTEN : WE_WRITE },
      ...(row.volume === null || row.volume <= 0 ? {} : { detail: [{ text: VOLUME, vars: { n: formatted(row.volume) } }] }),
    }));
    const more = facts.missing.length - ROWS;
    return [
      { block: "heading", level: 1, text: MISSING_HEADING, vars: { ...vars, n: facts.missing.length } },
      { block: "paragraph", text: MISSING_BODY },
      // Never empty: the reason needs two rows.
      { block: "list", items: measured(rows, at), emptyLine: WE_WRITE },
      ...(more <= 0 ? [] : [{ block: "paragraph", text: more === 1 ? MORE_ONE : MORE, vars: { n: more } } as const]),
      { block: "paragraph", text: MISSING_AFTER, vars },
    ];
  },
} satisfies Record<string, (facts: NoteFacts, vars: CopyVars, at: Date) => MailBlock[] | null>;

type Reason = keyof typeof REASONS;

/** The reasons each touch tries in order. The second's subject names AI, so it shows that reason or its own fallback, never another of these. */
const TRIED: Readonly<Record<NurtureTouch, readonly Reason[]>> = { 1: ["missing", "page"], 2: ["rival"], 3: ["page", "missing"] };
const TOUCHES: readonly NurtureTouch[] = [1, 2, 3];

/** The touch's reason whose data was read and that no earlier touch gave, or `null` for the fallback. */
function reasonOf(touch: NurtureTouch, facts: NoteFacts, vars: CopyVars, at: Date): { reason: Reason; blocks: MailBlock[] } | null {
  // A touch that led with a checkout showed none of its own, so a later one may still give it.
  const said = TOUCHES.filter((earlier) => earlier < touch && !(facts.checkout ?? []).includes(earlier)).map((earlier) => reasonOf(earlier, facts, vars, at)?.reason);
  for (const reason of TRIED[touch]) {
    const blocks = said.includes(reason) ? null : REASONS[reason](facts, vars, at);
    if (blocks !== null) return { reason, blocks };
  }
  return null;
}

export function buildNurture(a: {
  email: string;
  domain: string;
  touch: NurtureTouch;
  /** When it is sent, which decides the price it offers. */
  at?: Date;
  facts: NoteFacts;
  /** The founding places open when sent, `null` where the count was not read. */
  left: number | null;
}): LeadMail {
  const at = a.at ?? new Date();
  const index = a.touch - 1;
  const vars = noteVars(a.domain, at, WEEK_PLAN.days);
  const [heading, body] = FALLBACK[index] as readonly [CopyKey, CopyKey];
  const checkout: MailBlock[] = [
    { block: "heading", level: 1, text: CHECKOUT_TITLE, vars },
    { block: "paragraph", text: CHECKOUT_LINE, vars },
    ...(a.facts.page === null ? [] : [{ block: "paragraph", text: CHECKOUT_PAGE, vars: { ...vars, search: a.facts.page.search } } as const]),
  ];
  const leads = (a.facts.checkout ?? []).includes(a.touch);
  const reason = leads ? { blocks: checkout } : reasonOf(a.touch, a.facts, vars, at);
  // The inbox lines state the news the body leads with.
  const subject = !leads ? (SUBJECTS[index] as CopyKey) : a.touch === 3 ? CHECKOUT_SUBJECT_LAST : CHECKOUT_SUBJECT;
  return {
    subject,
    ...(leads ? { subjectVars: { domain: a.domain } } : {}),
    preheader: !leads ? preheaderOf(a.touch, at) : a.touch === 3 ? CHECKOUT_PREHEADER_LAST : CHECKOUT_PREHEADER,
    preheaderVars: vars,
    reason: REASON,
    blocks: [
      { block: "offerBand", at },
      ...(reason?.blocks ?? [
        { block: "heading", level: 1, text: heading, vars },
        { block: "paragraph", text: body, vars },
      ]),
      // The third fallback's headline and the checkout subject already say it is the last note.
      ...(a.touch === 3 && !leads && reason !== null ? [{ block: "paragraph", text: LAST } as const] : []),
      ...sellingBlocks({ domain: a.domain, at, vars, left: a.left }),
      // Only the last note is from the founder; an earlier one is from ReachKit, so its reply line says "we".
      ...(a.touch === 3 ? [{ block: "founder", text: leads ? FOUNDER_CHECKOUT : FOUNDER } as const] : leads ? [{ block: "paragraph", text: CHECKOUT_REPLY } as const] : []),
    ],
    optOut: optOutControlFor(a.email),
  };
}
