// The owner's daily digest: yesterday's figures, what waits for the owner with what to do, then everything else in plain words, and the
// week's section where one is due. A stored occasion or code is never shown as it is kept.
import type { JobId } from "@/jobs/types";
import type { FounderDue } from "@/lib/account/offer/due";
import { measured } from "@/lib/measure/measured";
import { COPY, copy, type CopyKey } from "@/lib/presentation/copy";
import type { CheckId } from "@/lib/publish/verify/checks";
import type { CopyVars, FactRow, ListRow, MailBlock } from "../../blocks/types";
import type { DayFigures, Figure, Work } from "../../ops/day";
import type { OpsAlertMail } from ".";
import { closedDomain, count, weekBlocks, type MarketWeek } from "./incident";

/** One stored occasion: how many times it was stored, and its distinct short codes. */
export interface DigestLine {
  readonly occasion: string;
  readonly count: number;
  readonly codes: readonly string[];
}

export interface DigestInput {
  readonly figures: DayFigures;
  /** What was stored since the last digest, and each founder's extra that came due; `null` where it could not be read. */
  readonly lines: readonly DigestLine[] | null;
  readonly due: readonly FounderDue[] | null;
  /** The week's section, `null` where none is due. */
  readonly week: MarketWeek | "unread" | null;
}

type Line = { readonly text: CopyKey; readonly vars?: CopyVars };

const NAMES_SHOWN = 12;

const DETAIL = "ops.digest.detail" satisfies CopyKey;
const WEEK_OF = "ops.digest.week-of" satisfies CopyKey;
const NEEDS_VENDOR_LOW_LEFT = "ops.digest.needs.vendor-low.left" satisfies CopyKey;
const NEEDS_PAYMENT_CHECKOUT = "ops.digest.needs.payment.checkout" satisfies CopyKey;
const NEEDS_RIVAL_CHANGE = "ops.digest.needs.rival-change.page" satisfies CopyKey;
const NOTES = "ops.digest.notes" satisfies CopyKey;
const SUBJECT_NOW = "ops.digest.subject.now" satisfies CopyKey;
const SUBJECT = "ops.digest.subject" satisfies CopyKey;
const HEADING = "ops.digest.heading" satisfies CopyKey;
const PREHEADER = "ops.digest.preheader" satisfies CopyKey;
const PREHEADER_UNREAD = "ops.digest.preheader.unread" satisfies CopyKey;
const NEEDS_NONE = "ops.digest.needs.none" satisfies CopyKey;
const BY_VENDOR = "ops.digest.spend.by-vendor" satisfies CopyKey;
const BY_WORK = "ops.digest.spend.by-work" satisfies CopyKey;
const LEAD = "ops.digest.lead" satisfies CopyKey;
const NEEDS_DUE_UNREAD = "ops.digest.needs.due-unread" satisfies CopyKey;
const REST_UNREAD = "ops.digest.rest.unread" satisfies CopyKey;
const WEEK_UNREAD = "ops.digest.week.unread" satisfies CopyKey;
const UNREAD = "ops.digest.unread" satisfies CopyKey;

const JOB: Readonly<Record<JobId, CopyKey>> = Object.freeze({
  "draft/generate": "ops.digest.job.draft",
  "publish/execute": "ops.digest.job.publish",
  "publish/retry": "ops.digest.job.publish",
  "weekly/refresh": "ops.digest.job.weekly",
  "lead/nurture": "ops.digest.job.lead-nurture",
  "lead/first-page": "ops.digest.job.lead-first-page",
  "account/maintenance": "ops.digest.job.maintenance",
  "account/daily": "ops.digest.job.daily",
  "scan/rescore": "ops.digest.job.rescore",
  "scan/finish-reads": "ops.digest.job.finish-reads",
});

const said = (detail: string): Line => ({ text: DETAIL, vars: { detail } });
/** The last word of a code that ends in a website, or nothing where the code was cut. */
const domainIn = (code: string): Line[] => (closedDomain(code) !== "unknown" && code.includes(".") ? [said(code)] : []);
const jobIn = (code: string): Line[] => {
  const key = JOB[code.split(" ")[0] as JobId];
  return key === undefined ? [] : [{ text: key }];
};
const nothing = (): Line[] => [];

/** What each occasion's code has to add to its line; a code that says nothing to a reader adds nothing. */
const EVENTS: Readonly<Record<string, (code: string) => Line[]>> = Object.freeze({
  "job-failed": jobIn,
  "dead-lettered": jobIn,
  "job-stale": jobIn,
  "market-too-small": nothing,
  "replan-committed": domainIn,
  "serp-unreadable": nothing,
  "page-not-stored": (code: string) => [said(code)],
  "mail-unsent": nothing,
  "step-retried": nothing,
  "weekly-failed": (code: string) => (/^\d{4}-\d{2}-\d{2}/.test(code) ? [{ text: WEEK_OF, vars: { day: dayMonth(code.slice(0, 10)) } } as const] : []),
  hot: nothing,
  "box-trigger": nothing,
  "fit-unscored": (code: string) => domainIn(code.split(" ").at(-1)!),
  "model-call-failed": nothing,
  "free-page-asked": nothing,
  "free-page-delivered": nothing,
  "free-page-failed": nothing,
  "free-page-kept": nothing,
  paid: (code: string) => [said(code)],
  // Listed only where the figures above do not name them, so by the id Stripe finds them by.
  cancelled: (code: string) => [said(code)],
  "card-failed": (code: string) => [said(code)],
  warn: nothing,
  reached: nothing,
  "free-scan-bound": nothing,
});

const STOPPED: Readonly<Record<string, CopyKey>> = { bounced: "ops.digest.needs.bounced", complained: "ops.digest.needs.complained", "sign-in-blocked": "ops.digest.needs.sign-in-blocked" };

const FIRST_PAGE: Readonly<Record<CheckId, CopyKey>> = {
  reachable: "ops.digest.needs.first-page.reachable",
  indexable: "ops.digest.needs.first-page.indexable",
  sitemap: "ops.digest.needs.first-page.sitemap",
  aiReadable: "ops.digest.needs.first-page.ai-readable",
};

/** The occasions that wait for the owner: what to do, and what each code names. */
const NEEDS: Readonly<Record<string, { readonly does: CopyKey; readonly names: (code: string) => Line[] }>> = Object.freeze({
  "vendor-low": { does: "ops.digest.needs.vendor-low", names: (code: string) => [{ text: NEEDS_VENDOR_LOW_LEFT, vars: { left: code } } as const] },
  "production-build-failed-twice": { does: "ops.digest.needs.build", names: nothing },
  "mail-stopped": {
    does: "ops.digest.needs.mail-stopped",
    names: (code: string) => {
      const [domain = "", cause = ""] = code.split(" ");
      // A long website's cause is cut from its code.
      return STOPPED[cause] === undefined ? [said(closedDomain(domain))] : [{ text: STOPPED[cause], vars: { domain: closedDomain(domain) } }];
    },
  },
  "first-page-failed": {
    does: "ops.digest.needs.first-page",
    names: (code: string) => {
      const [check, domain = ""] = code.split(" ");
      return [{ text: FIRST_PAGE[check as CheckId], vars: { domain: closedDomain(domain) } }];
    },
  },
  "rival-change-held": {
    does: "ops.digest.needs.rival-change",
    names: (code: string) => {
      // The digest puts the event's page, competitor and reason in place of its code; a code it could not read names nothing.
      const [page = "", competitor, ...why] = code.split(" ");
      return competitor === undefined ? [] : [{ text: NEEDS_RIVAL_CHANGE, vars: { page, competitor: closedDomain(competitor), why: why.join(" ") } } as const];
    },
  },
  "payment-unprovisioned": { does: "ops.digest.needs.payment", names: (code: string) => [{ text: NEEDS_PAYMENT_CHECKOUT, vars: { end: code.split("…").at(-1)! } } as const] },
});

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const plain = (n: number): string => String(Math.round(n * 10) / 10);

function dayMonth(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${day}T00:00:00Z`));
}

const withUsual = (figure: Figure, as: (n: number) => string = plain): string => copy("ops.digest.figure", { n: as(figure.day), usual: as(figure.usual) });
/** A figure at 0 whose average is 0 too says nothing, so its line is left out; one not read is kept and says so. */
const spoken = (figure: Figure | null): boolean => figure === null || plain(figure.day) !== "0" || plain(figure.usual) !== "0";
const fact = (label: CopyKey, figure: Figure | null, as?: (n: number) => string): FactRow => ({ label, value: figure === null ? copy(UNREAD) : withUsual(figure, as) });
/** The rows whose figure has something to say; `always` ones stand at 0 too. */
const figures = (rows: readonly { readonly label: CopyKey; readonly figure: Figure | null; readonly always?: true }[]): FactRow[] => rows.filter((row) => row.always || spoken(row.figure)).map((row) => fact(row.label, row.figure));
const facts = (items: readonly FactRow[]): MailBlock => ({ block: "facts", face: "body", items });
const section = (text: CopyKey): MailBlock => ({ block: "heading", level: 2, text });
const list = (rows: readonly ListRow[], emptyLine: CopyKey, label?: CopyKey): MailBlock =>
  // An empty list would have the frame say the whole mail has nothing to report.
  rows.length === 0 ? { block: "paragraph", text: emptyLine } : { block: "list", ...(label === undefined ? {} : { label }), items: measured(rows, new Date()), emptyLine };

function peopleBlocks(f: DayFigures): MailBlock[] {
  const named = (key: CopyKey, of: { readonly who: readonly string[] } | null) => (of?.who ?? []).map((domain): ListRow => ({ label: key, vars: { domain } }));
  const who = [
    ...named("ops.digest.who.customer", f.customers),
    ...named("ops.digest.who.cancelled", f.cancelled),
    ...named("ops.digest.who.card-failed", f.cardFailed),
    ...(f.leads?.who ?? []).map((lead): ListRow => ({ label: `ops.digest.who.${lead.got}`, vars: { domain: lead.domain } })),
  ];
  const more = who.length - NAMES_SHOWN;
  const shown = more > 0 ? [...who.slice(0, NAMES_SHOWN), { label: "ops.digest.who.more", vars: { n: more } } as const] : who;
  return [
    section("ops.digest.people"),
    facts([
      ...figures([
        { label: "ops.digest.leads", figure: f.leads?.figure ?? null, always: true },
        { label: "ops.digest.users", figure: f.users },
        { label: "ops.digest.customers", figure: f.customers?.figure ?? null, always: true },
        { label: "ops.digest.cancelled", figure: f.cancelled?.figure ?? null },
        { label: "ops.digest.card-failed", figure: f.cardFailed?.figure ?? null },
      ]),
      { label: "ops.digest.paying", value: f.paying === null ? copy(UNREAD) : count(f.paying.count) },
      ...(f.paying?.count === 0 ? [] : [{ label: "ops.digest.month", value: f.paying === null ? copy(UNREAD) : `€${f.paying.monthEurCents / 100}` } as const]),
    ]),
    ...(shown.length === 0 ? [] : [list(shown, "ops.digest.rest.none", "ops.digest.who")]),
  ];
}

/** A vendor's or a kind of work's name from the owner's cost page. */
function costName(of: "vendor" | "activity" | "segment", name: string): CopyKey {
  const key = `overview.costs.${of}.${name}`;
  return key in COPY ? (key as CopyKey) : "ops.digest.spend.other";
}

function spendBlocks(f: DayFigures): MailBlock[] {
  const { spend, limitCents } = f;
  const limit = spend === null || limitCents === null ? copy(UNREAD) : copy("ops.digest.spend.limit.of", { percent: Math.round((spend.total.day / limitCents) * 100), limit: dollars(limitCents) });
  const each = (of: "vendor" | "activity", rows: readonly (readonly [string, Figure])[]): MailBlock[] => (rows.length === 0 ? [] : [{ block: "paragraph", text: of === "vendor" ? BY_VENDOR : BY_WORK }, facts(rows.map(([name, figure]) => fact(costName(of, name), figure, dollars)))]);
  const ours = (spend?.ours ?? []).map(([name, cents]) => `${`overview.costs.segment.${name}` in COPY ? copy(costName("segment", name)) : name} ${dollars(cents)}`);
  return [
    section("ops.digest.spend"),
    facts([
      fact("ops.digest.spend.total", spend?.total ?? null, dollars),
      { label: "ops.digest.spend.limit", value: limit },
      ...(ours.length === 0 ? [] : [{ label: "ops.digest.spend.ours", value: ours.join(", ") } as const]),
    ]),
    ...each("vendor", spend?.vendors ?? []),
    ...each("activity", spend?.work ?? []),
  ];
}

const WORK = [
  ["written", "ops.digest.done.written"],
  ["published", "ops.digest.done.published"],
  ["corrected", "ops.digest.done.corrected"],
  ["failed", "ops.digest.done.failed"],
  ["scansFinished", "ops.digest.done.scans"],
  ["scansFailed", "ops.digest.done.scans-failed"],
] as const satisfies readonly (readonly [keyof Work, CopyKey])[];

/** Our own site's pages and weekly scan, on one line under its name. */
function ownRow({ domain, work }: NonNullable<DayFigures["own"]>[number]): ListRow {
  const parts = WORK.flatMap(([key, label]) => {
    const figure = work[key];
    return key === "published" || spoken(figure) ? [`${copy(label)}: ${figure === null ? copy(UNREAD) : withUsual(figure)}`] : [];
  });
  return { label: "ops.digest.done.own", vars: { domain: closedDomain(domain) }, detail: [said(parts.join(" · "))] };
}

const doneBlocks = (f: DayFigures): MailBlock[] => [
  section("ops.digest.done"),
  facts(
    figures([
      ...WORK.map(([key, label]) => ({ label, figure: f.work[key], ...(key === "written" || key === "published" ? { always: true as const } : {}) })),
      { label: "ops.digest.done.visits", figure: f.visits?.all ?? null },
      // Not read is said once, on the line above.
      ...(f.visits === null ? [] : [{ label: "ops.digest.done.visits-google", figure: f.visits.google } as const, { label: "ops.digest.done.visits-ai", figure: f.visits.ai } as const]),
      { label: "ops.digest.done.mails", figure: f.mailsSent },
      { label: "ops.digest.done.mails-unsent", figure: f.mailsUnsent },
    ])
  ),
  ...(f.own === null || f.own.length === 0 ? [] : [list(f.own.map(ownRow), "ops.digest.rest.none")]),
];

/** One founder's extra the owner owes, and who to: the founder place where no site is held yet. */
function dueRow({ place, domain, days, by }: FounderDue): ListRow {
  const on = dayMonth(by.toISOString().slice(0, 10));
  const detail = [said(domain === null ? `founder place ${count(place)}` : closedDomain(domain))];
  return days === null ? { label: "ops.digest.due.video", vars: { on, time: by.toISOString().slice(11, 16) }, detail } : { label: "ops.digest.due.check-in", vars: { day: count(days), on }, detail };
}

/** A line's details, each said once: two codes may name one job. */
const detailOf = (codes: readonly string[], names: (code: string) => Line[]): Line[] => [...new Map(codes.flatMap(names).map((line) => [JSON.stringify(line), line])).values()];

const needRow = (line: DigestLine): ListRow => ({ label: NEEDS[line.occasion]!.does, detail: detailOf(line.codes, NEEDS[line.occasion]!.names) });

function eventRow(line: DigestLine): ListRow {
  const names = EVENTS[line.occasion];
  return names === undefined
    ? { label: "ops.digest.event.other", vars: { n: count(line.count) } }
    : { label: `ops.digest.event.${line.occasion}` as CopyKey, vars: { n: count(line.count) }, detail: detailOf(line.codes, names) };
}

const isNeed = (line: DigestLine): boolean => Object.hasOwn(NEEDS, line.occasion);

/** Lines no row could be written for, told at once so nothing is dropped. */
export function buildLinesNow(lines: readonly DigestLine[]): OpsAlertMail {
  return { subject: SUBJECT_NOW, blocks: [list(lines.map((line) => (isNeed(line) ? needRow(line) : eventRow(line))), "ops.digest.rest.none")] };
}

/** The occasions the day's figures count and name themselves, where they were read. */
export const countedAbove = (f: DayFigures): ReadonlySet<string> =>
  new Set([...(f.leads === null ? [] : ["free-page-asked"]), ...(f.customers === null ? [] : ["paid"]), ...(f.cancelled === null ? [] : ["cancelled"]), ...(f.cardFailed === null ? [] : ["card-failed"])]);

/** The day's one mail, sent on a quiet day too. */
export function buildOwnerDigest({ figures: f, lines, due, week }: DigestInput): OpsAlertMail {
  const needs = [...(due ?? []).map(dueRow), ...(lines ?? []).filter(isNeed).map(needRow)];
  const day = dayMonth(f.day), or = (value: string | undefined) => value ?? copy(UNREAD);
  return {
    subject: SUBJECT,
    ...(due === null || lines === null ? { preheader: PREHEADER_UNREAD, preheaderVars: { n: needs.length } } : needs.length === 0 ? { preheader: NEEDS_NONE } : { preheader: PREHEADER, preheaderVars: { n: needs.length } }),
    subjectVars: { leads: or(f.leads?.figure.day.toString()), customers: or(f.customers?.figure.day.toString()), spend: or(f.spend === null ? undefined : dollars(f.spend.total.day)) },
    blocks: [
      { block: "heading", level: 1, text: HEADING, vars: { day } },
      { block: "paragraph", text: LEAD },
      ...peopleBlocks(f),
      ...spendBlocks(f),
      ...doneBlocks(f),
      section("ops.digest.needs"),
      ...(due === null ? [{ block: "paragraph", text: NEEDS_DUE_UNREAD } as const] : []),
      ...(due === null && needs.length === 0 ? [] : [list(needs, "ops.digest.needs.none")]),
      section("ops.digest.rest"),
      lines === null ? { block: "paragraph", text: REST_UNREAD } : list(lines.filter((line) => !isNeed(line)).map(eventRow), "ops.digest.rest.none"),
      ...(week === null ? [] : [section("ops.digest.week"), ...(week === "unread" ? [{ block: "paragraph", text: WEEK_UNREAD } as const] : weekBlocks(week))]),
      { block: "paragraph", tone: "quiet", text: NOTES },
    ],
  };
}
