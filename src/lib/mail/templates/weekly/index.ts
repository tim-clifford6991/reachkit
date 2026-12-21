// SPEC §8 — the Monday mail tells one story in a fixed shape: the greeting, then the calm line or the critical needs-you and
// connect notices, what we did, the results, this week's pages, the pace line and one button.
// A block list only (ADR-040). The results are Overview's own tiles in their own words, a fall in words and muted ink
// like any change; the standing line sends the reader to Overview. Footer links are the caller's: each carries a token only it can sign.
// A page and an opportunity are named by their search: titles are model text, which REQ-093 keeps out (§8, ADR-012).
import { env } from "@/lib/config/env";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { Tile } from "@/lib/measure/results";
import { changeWords, ofWords, TILE_NAME, underWords, type TileFormat } from "@/lib/measure/results-words";
import type { CopyKey } from "@/lib/presentation/copy";
import type { weekSupply } from "@/lib/opportunities";
import { localDay } from "@/lib/scan/weekly/week";
import { formatMailDayMonth, formatMailWeekday } from "../../blocks/format";
import type { CopyVars, ListRow, MailBlock, StatRow } from "../../blocks/types";

const ACTION = "mail.weekly.action" satisfies CopyKey;
const REASON = "mail.reason.weekly" satisfies CopyKey;
const HI = "mail.weekly.hi" satisfies CopyKey;
const HI_UNNAMED = "mail.weekly.hi.unnamed" satisfies CopyKey;
const CALM = "mail.weekly.calm" satisfies CopyKey;
const NEEDS_YOU_ACTION = "mail.weekly.needsYou.action" satisfies CopyKey;
const CONNECT = "mail.weekly.connect" satisfies CopyKey;
const CONNECT_ACTION = "mail.weekly.connect.action" satisfies CopyKey;
const BLOG_LINK = "mail.weekly.blog-link" satisfies CopyKey;
const DID = "mail.weekly.did" satisfies CopyKey;
const DID_KIND = { new: "calendar.card.new-page", update: "calendar.card.update" } as const satisfies Record<string, CopyKey>;
const DID_CHECKED = "mail.weekly.did.checked" satisfies CopyKey;
const FACT = {
  said: { now: "mail.weekly.fact.now", gone: "mail.weekly.fact.gone", settings: "mail.weekly.fact.settings" },
  example: "mail.weekly.fact.example",
  rival: { one: "mail.weekly.fact.rival.done.one", many: "mail.weekly.fact.rival.done", example: "mail.weekly.fact.rival.example" },
  pending: { one: "mail.weekly.fact.pending.one", many: "mail.weekly.fact.pending" },
  paused: { one: "mail.weekly.fact.paused.one", many: "mail.weekly.fact.paused" },
  done: { one: "mail.weekly.fact.done.one", many: "mail.weekly.fact.done" },
  stop: "mail.weekly.fact.stop",
  left: { one: "mail.weekly.fact.left.one", many: "mail.weekly.fact.left.many", item: "mail.weekly.fact.left.item", more: "mail.weekly.fact.left.more" },
} as const satisfies Record<string, CopyKey | Record<string, CopyKey>>;
const SET_ASIDE = {
  replaced: { one: "mail.weekly.setAside.one", many: "mail.weekly.setAside.many" },
  unreplaced: { one: "mail.weekly.setAside.one.unreplaced", many: "mail.weekly.setAside.many.unreplaced" },
} as const satisfies Record<string, Record<string, CopyKey>>;
const RESULTS = "mail.weekly.results" satisfies CopyKey;
const STANDING = "mail.weekly.standing" satisfies CopyKey;
const NEXT = "mail.weekly.next" satisfies CopyKey;
// An empty week says the week's supply as This week's supply line does; a supply that cannot leave a week empty says nothing.
type WeekSupply = NonNullable<Awaited<ReturnType<typeof weekSupply>>>;
const NEXT_EMPTY = { measuring: "mail.weekly.next.measuring", exhausted: "mail.weekly.next.exhausted", short: "mail.weekly.next.short", unmeasured: "mail.weekly.next.unmeasured" } as const satisfies Record<string, CopyKey>;
const NEXT_ITEM = "mail.weekly.next.item" satisfies CopyKey;
const NEXT_WHY = "mail.weekly.next.why" satisfies CopyKey;
const NEXT_STOP = "mail.weekly.next.stop" satisfies CopyKey;
const NEXT_EDIT = "mail.weekly.next.edit" satisfies CopyKey;
const NEXT_ALL = "mail.weekly.next.all" satisfies CopyKey;
const NEXT_FEW = { one: "mail.weekly.next.few.one", many: "mail.weekly.next.few" } as const satisfies Record<string, CopyKey>;
const PACE = "mail.weekly.pace" satisfies CopyKey;
// After two months the "can take months" line reads as a reason to leave, not a promise.
const PACE_WEEKS = 8;
/** Visits' clicks line, in the tile's own words. */

/** The subject is the first of these that applies (owner E). */
const SUBJECT = {
  blocked: "mail.weekly.blocked.subject",
  firstPage: "mail.weekly.first-page.subject",
  firstVisit: "mail.weekly.first-visit.subject",
  firstClick: "mail.weekly.first-click.subject",
  pages: { one: "mail.weekly.pages.one.subject", many: "mail.weekly.pages.subject" },
  week: "mail.weekly.week.subject",
} as const;
const PREHEADER = {
  blocked: "mail.weekly.preheader.blocked",
  firstPage: "mail.weekly.first-page.preheader",
  firstVisit: "mail.weekly.first-visit.preheader",
  firstClick: "mail.weekly.first-click.preheader",
  week: "mail.weekly.preheader",
} as const satisfies Record<string, CopyKey>;
/** The first-ever events, in the order a subject takes them. */
const FIRSTS = ["firstPage", "firstVisit", "firstClick"] as const;

/** A page's day line, by whether it goes live today. */
const DAY_LINE = { today: "mail.weekly.next.day.new.today", later: "mail.weekly.next.day.new" } as const satisfies Record<string, CopyKey>;

/** Each list writes out the first three and links the rest to Plan. */
const WRITTEN_OUT = 3;

/** A week planned in full: fewer is said as the pages the business can answer well, never as days without one. */
const FULL_WEEK = 7;

/** A page the week planned: its search and, once its day is committed,
 *  that day, why it was chosen and its two links. */
export interface WeeklyNext {
  readonly targetQuery: string;
  /** `YYYY-MM-DD`, site-local. */
  readonly day?: string;
  /** Why the week chose it, as Plan says it; absent where nothing is stored. */
  readonly why?: string;
  readonly stopHref?: string;
  readonly editHref?: string;
}

/** The mail's own date, the site's publish time as the clock writes it, and Plan's address. */
export interface WeeklyCalendar {
  readonly today: string;
  readonly time: string;
  readonly planHref: string;
}

export interface WeeklyMail {
  /** UI-SPEC S20's footer line: why this mail arrived. */
  readonly reason?: CopyKey;
  readonly subject: CopyKey;
  readonly subjectVars?: CopyVars;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
}

/** SPEC §8: the one critical item needing the customer this week; absent, the calm line stands instead. */
export interface WeeklyNeedsYou {
  readonly line: CopyKey;
  readonly vars?: CopyVars;
  readonly href: string;
}

/** The hosted blog the main site does not link, in the one mail that names it, opening its Site Fixes row. */
export interface WeeklyBlogLink {
  readonly host: string;
  readonly href: string;
  /** When a reading found it. */
  readonly at: Date;
}

/** A page that went live last week, by its search, at its live address. */
export interface WeeklyDidPage {
  readonly search: string;
  readonly liveUrl: string;
  readonly update: boolean;
}

/** What ReachKit did last week, from publication, draft and scan rows. */
export interface WeeklyDid {
  /** When the rows were read. */
  readonly at: Date;
  readonly pages: readonly WeeklyDidPage[];
  /** Pages the daily re-check set aside, and what the week's stored days say filled them; absent or 0, no line. */
  readonly setAside?: { readonly n: number; readonly arm: "replaced" | "unreplaced" };
  /** A competitor or category ReachKit itself changed (owner G), each with its reason. */
  readonly market?: readonly { readonly line: CopyKey; readonly vars: CopyVars }[];
  /** This week's pass: Google searches read and AI questions asked; said only when no page went live. */
  readonly checked?: { readonly searches: number; readonly questions: number };
  /** Each fact the business changed that this week's pass set our pages to match (SPEC §7). */
  readonly facts?: readonly WeeklyFact[];
  /** Competitor claims removed since the last mail, told once and without a stop. */
  readonly rival?: { readonly n: number; readonly example?: WeeklyExample };
}

/** One page's sentence before and after its correction. */
export interface WeeklyExample {
  readonly title: string;
  readonly before: string;
  readonly after: string;
}

/** One changed fact: where the business changed it, its words, and the pages we change or left. */
export interface WeeklyFact {
  /** The site says something new, no longer says the old words, or the customer changed them in Settings. */
  readonly said: { readonly arm: "now" | "gone" | "settings"; readonly vars: CopyVars };
  readonly example?: WeeklyExample;
  /** The pages we change; 0 where every page was left. */
  readonly n: number;
  /** The first go-live, in the site's day and clock; absent where none is known. */
  readonly when?: { readonly day: string; readonly time: string };
  readonly paused: boolean;
  /** The window is 0 h: said in the past tense, with no stop. */
  readonly done: boolean;
  readonly stopHref?: string;
  /** The first pages left, each by its search and its own screen; `k` counts them all. */
  readonly left: readonly { readonly search: string; readonly href: string }[];
  readonly k: number;
}

/** Overview's four tiles at send time, and the days their lines name. */
export interface WeeklyResults {
  readonly tiles: readonly Tile[];
  /** When the rows were read: the send. */
  readonly at: Date;
  /** `YYYY-MM-DD`: the next pass. */
  readonly due: string;
  /** `YYYY-MM-DD`: the first planned page's day; `null` where none is planned. */
  readonly goLive: string | null;
  readonly zone: string;
  /** This week's pass read the site's first page on Google's first page, ever. */
  readonly firstPage: boolean;
  /** Last week counted the site's first visit from Google, an AI app or another site, ever. */
  readonly firstVisit?: boolean;
  /** Last week counted the site's first click through to the business, ever; never while clicks are off. */
  readonly firstClick?: boolean;
}

export function buildWeekly(a: {
  /** Who the mail greets and which week of service it is. */
  greeting: { readonly name: string | null; readonly week: number; readonly business: string };
  /** The address waiting to be connected, or a live one visitors cannot open, with its own line and action; absent once working. */
  connect?: { readonly host: string; readonly href: string; readonly text?: CopyKey; readonly action?: CopyKey };
  /** The one critical thing waiting on the customer, where there is one. */
  needsYou?: WeeklyNeedsYou;
  /** Named once, in the first mail after a reading found it; absent every other week. */
  blogLink?: WeeklyBlogLink;
  /** Absent on a week that measured nothing, or only its facts there: the whole-mail line says so once, and no number is stated. */
  did?: WeeklyDid;
  /** The week measured nothing, whatever `did` holds: a changed fact is still told, and no measured line moves. */
  unmeasured?: boolean;
  /** Absent where the week measured nothing or the tiles' rows could not be read. */
  results?: WeeklyResults;
  /** In date order. `unmeasured` omits the section; measured-empty states the supply's empty line, never padded. */
  next: Measured<readonly WeeklyNext[]>;
  /** The week's supply, read only where its pages are measured and none; absent, an empty week states no line. */
  supply?: WeekSupply | null;
  /** The week's dates and publish time; absent, no calm line. */
  calendar?: WeeklyCalendar;
}): WeeklyMail {
  const g = a.greeting;
  const blocked = a.needsYou !== undefined || a.connect !== undefined;
  const first = FIRSTS.find((event) => a.results?.[event] === true);
  const subject = subjectOf(blocked, first, a.did, g);
  const measuredWeek = a.did !== undefined && a.unmeasured !== true;
  // A week that needs the customer makes their action the one solid button: Connect first, else the needs-you action.
  const solid = a.connect !== undefined ? "connect" : a.needsYou !== undefined ? "needsYou" : "overview";
  return {
    ...subject,
    preheader: blocked ? PREHEADER.blocked : first !== undefined ? PREHEADER[first] : PREHEADER.week,
    reason: REASON,
    blocks: [
      g.name === null || g.name.trim() === ""
        ? { block: "heading", level: 1, text: HI_UNNAMED, vars: { week: String(g.week), business: g.business } }
        : { block: "heading", level: 1, text: HI, vars: { name: g.name.trim(), week: String(g.week), business: g.business } },
      // A critical week leads with why nothing goes live (owner F); otherwise the calm line.
      ...(blocked || a.calendar === undefined ? [] : [{ block: "paragraph", text: CALM, vars: { time: a.calendar.time } } as const]),
      ...(a.connect === undefined
        ? []
        : ([
            { block: "notice", text: a.connect.text ?? CONNECT, vars: { host: a.connect.host } },
            { block: "action", label: a.connect.action ?? CONNECT_ACTION, href: a.connect.href, variant: solid === "connect" ? "primary" : "secondary" },
          ] as const)),
      ...(a.needsYou === undefined
        ? []
        : ([
            { block: "notice", text: a.needsYou.line, ...(a.needsYou.vars === undefined ? {} : { vars: a.needsYou.vars }) },
            { block: "action", label: NEEDS_YOU_ACTION, href: a.needsYou.href, variant: solid === "needsYou" ? "primary" : "secondary" },
          ] as const)),
      ...(a.blogLink === undefined
        ? []
        : [{ block: "list", items: measured<readonly ListRow[]>([{ label: BLOG_LINK, vars: { host: a.blogLink.host }, href: a.blogLink.href }], a.blogLink.at), emptyLine: BLOG_LINK } as const]),
      ...(a.did === undefined ? [] : didBlocks(a.did, a.calendar)),
      ...(a.results === undefined ? [] : resultBlocks(a.results)),
      ...(measuredWeek ? [{ block: "paragraph", text: STANDING, tone: "quiet" } as const] : []),
      ...weekBlocks(a.next, a.calendar, a.supply),
      ...(measuredWeek && g.week <= PACE_WEEKS ? [{ block: "paragraph", text: PACE, tone: "quiet" } as const] : []),
      // S20's one solid button unless the week needs the customer, absolute: an inbox resolves no relative path.
      { block: "action", label: ACTION, href: new URL("/app", env.NEXT_PUBLIC_APP_URL).toString(), variant: solid === "overview" ? "primary" : "secondary" },
      // A week that measured nothing: the standing line sits under the whole-mail line, which stands above the actions.
      ...(measuredWeek ? [] : [{ block: "paragraph", text: STANDING, tone: "quiet" } as const]),
    ],
  };
}

/** Blocked, then a first-ever event, then pages that went live last week, else the week. */
function subjectOf(blocked: boolean, first: (typeof FIRSTS)[number] | undefined, did: WeeklyDid | undefined, g: { week: number; business: string }): { subject: CopyKey; subjectVars?: CopyVars } {
  if (blocked) return { subject: SUBJECT.blocked };
  if (first !== undefined) return { subject: SUBJECT[first] };
  const live = did?.pages.filter((page) => !page.update).length ?? 0;
  if (live > 0) return live === 1 ? { subject: SUBJECT.pages.one } : { subject: SUBJECT.pages.many, subjectVars: { n: String(live) } };
  return { subject: SUBJECT.week, subjectVars: { week: String(g.week), business: g.business } };
}

/** What we did: up to three live pages and a link to the rest, the set-aside line, ReachKit's own market change, or what was checked. */
function didBlocks(did: WeeklyDid, calendar: WeeklyCalendar | undefined): readonly MailBlock[] {
  const rows: ListRow[] = did.pages.slice(0, WRITTEN_OUT).map((page) => ({
    label: NEXT_ITEM,
    vars: { search: page.search },
    href: page.liveUrl,
    pill: { text: DID_KIND[page.update ? "update" : "new"] },
  }));
  if (did.pages.length > WRITTEN_OUT && calendar !== undefined) {
    rows.push({ links: [{ label: NEXT_ALL, vars: { n: String(did.pages.length) }, href: calendar.planHref }] });
  }
  const lines: MailBlock[] = [];
  // Told once, with nothing asked: no link and no button follow it (owner O7).
  const aside = did.setAside;
  if (aside?.n === 1) lines.push({ block: "paragraph", text: SET_ASIDE[aside.arm].one });
  else if (aside !== undefined && aside.n > 1) lines.push({ block: "paragraph", text: SET_ASIDE[aside.arm].many, vars: { n: String(aside.n) } });
  for (const change of did.market ?? []) lines.push({ block: "paragraph", text: change.line, vars: change.vars });
  for (const fact of did.facts ?? []) lines.push({ block: "list", items: measured(factRows(fact), did.at), emptyLine: DID });
  if (did.rival !== undefined) lines.push({ block: "list", items: measured(rivalRows(did.rival), did.at), emptyLine: DID });
  if (rows.length === 0 && did.checked !== undefined) {
    lines.push({ block: "paragraph", text: DID_CHECKED, vars: { searches: String(did.checked.searches), questions: String(did.checked.questions) } });
  }
  if (rows.length === 0 && lines.length === 0) return [];
  return [
    { block: "heading", level: 2, text: DID },
    ...(rows.length === 0 ? [] : [{ block: "list", items: measured(rows, did.at), emptyLine: DID } as const]),
    ...lines,
  ];
}

/** One fact's paragraph: its line with its Stop, then the pages left, three by name and the rest counted. A clause it
 *  cannot state truly (no page changed, no known time, publishing paused) is dropped, never written as 0. */
function factRows(f: WeeklyFact): ListRow[] {
  const size = f.n === 1 ? "one" : "many", n = String(f.n);
  const effect = f.n === 0 ? [] : f.done ? [{ text: FACT.done[size], vars: { n } }] : f.paused ? [{ text: FACT.paused[size], vars: { n } }] : f.when === undefined ? [] : [{ text: FACT.pending[size], vars: { n, ...f.when } }];
  return [
    { label: FACT.said[f.said.arm], vars: f.said.vars, detail: effect, ...(f.stopHref === undefined || f.n === 0 ? {} : { links: [{ label: FACT.stop, href: f.stopHref }] }) },
    ...(f.example === undefined || f.n === 0 ? [] : [{ label: FACT.example, vars: { ...f.example } }]),
    ...(f.k === 0 ? [] : [{ label: f.k === 1 ? FACT.left.one : FACT.left.many, vars: { k: String(f.k) } }]),
    ...f.left.slice(0, WRITTEN_OUT).map((page) => ({ label: FACT.left.item, vars: { search: page.search }, href: page.href })),
    ...(f.k > WRITTEN_OUT ? [{ label: FACT.left.more, vars: { m: String(f.k - WRITTEN_OUT) } }] : []),
  ];
}

/** The competitor claims removed: how many pages, and one page's removed sentence. */
const rivalRows = (r: NonNullable<WeeklyDid["rival"]>): ListRow[] => [
  { label: r.n === 1 ? FACT.rival.one : FACT.rival.many, vars: { n: String(r.n) } },
  ...(r.example === undefined ? [] : [{ label: FACT.rival.example, vars: { title: r.example.title, before: r.example.before } }]),
];

/** Overview's four tiles, each with its figure, of line, change line and the line beneath, in the tile's own words. */
function resultBlocks(r: WeeklyResults): readonly MailBlock[] {
  // A change's date is an instant, read in the site's zone; the due and go-live days are already its days, held at noon UTC.
  const f: TileFormat = { count: String, date: (at) => formatMailDayMonth(localDay(at, r.zone)), day: (at) => formatMailDayMonth(at.toISOString().slice(0, 10)) };
  const dates = { due: new Date(`${r.due}T12:00:00Z`), goLive: r.goLive === null ? null : new Date(`${r.goLive}T12:00:00Z`) };
  const row = (tile: Tile): StatRow => {
    const of = ofWords(tile, f);
    const change = tile.change === null ? null : changeWords(tile.key, tile.change, dates, f);
    const lines = [change, underWords(tile, f)].filter((line) => line !== null);
    const detail = lines.length === 0 ? {} : { detail: lines };
    // Not counted yet is the tile's dash: its of line stands where the figure would.
    if (tile.n === null) return { label: TILE_NAME[tile.key], value: unmeasured("not_attempted", r.at), format: "integer", unmeasuredLine: of.text, ...(of.vars === undefined ? {} : { unmeasuredVars: of.vars }), ...detail };
    return { label: TILE_NAME[tile.key], value: measured(tile.n, r.at), format: "integer", note: of, ...detail };
  };
  const items = r.tiles.map(row);
  return items.length === 0 ? [] : [{ block: "heading", level: 2, text: RESULTS }, { block: "stats", shape: "tiles", items }];
}

/** "This week's pages": title, the first pages with why and two links, a link to Plan, and a short week said as such. */
function weekBlocks(next: Measured<readonly WeeklyNext[]>, calendar: WeeklyCalendar | undefined, supply: WeekSupply | null | undefined): readonly MailBlock[] {
  if (next.kind === "unmeasured") return [];
  const n = next.value.length;
  const empty = supply != null && supply.kind in NEXT_EMPTY ? NEXT_EMPTY[supply.kind as keyof typeof NEXT_EMPTY] : null;
  return [
    { block: "heading", level: 2, text: NEXT },
    ...(n === 0 && empty === null ? [] : [{ block: "list", items: { ...next, value: nextRows(next.value, calendar) }, emptyLine: empty ?? NEXT /* never drawn: the list has rows */, ...(supply?.kind === "short" ? { emptyVars: { days: String(supply.days) } } : {}) } as const]),
    ...(n === 0 || n >= FULL_WEEK ? [] : [{ block: "paragraph", text: n === 1 ? NEXT_FEW.one : NEXT_FEW.many, vars: { n: String(n) } } as const]),
  ];
}

/** The first pages written out, each as its day, its search, why, and Stop and Edit; then one link to Plan for the rest. */
function nextRows(next: readonly WeeklyNext[], calendar: WeeklyCalendar | undefined): readonly ListRow[] {
  const shown = calendar === undefined ? next : next.slice(0, WRITTEN_OUT);
  const rows = shown.map((page): ListRow => {
    if (page.day === undefined || calendar === undefined) return { label: NEXT_ITEM, vars: { search: page.targetQuery } };
    const today = page.day === calendar.today;
    return {
      lead: {
        text: today ? DAY_LINE.today : DAY_LINE.later,
        vars: { day: formatMailWeekday(page.day), time: calendar.time, ...(today ? {} : { date: formatMailDayMonth(page.day) }) },
      },
      label: NEXT_ITEM,
      vars: { search: page.targetQuery },
      ...(page.why === undefined ? {} : { detail: [{ text: NEXT_WHY, vars: { reason: page.why } }] }),
      links: [
        ...(page.stopHref === undefined ? [] : [{ label: NEXT_STOP as CopyKey, href: page.stopHref }]),
        ...(page.editHref === undefined ? [] : [{ label: NEXT_EDIT as CopyKey, href: page.editHref }]),
      ],
    };
  });
  if (shown.length === next.length || calendar === undefined) return rows;
  return [...rows, { links: [{ label: NEXT_ALL, vars: { n: String(next.length) }, href: calendar.planHref }] }];
}

/** A page by its search; with none stored, its address's last path words, never the raw URL. */
export function nameOf(search: string | null | undefined, liveUrl: string): string {
  if (search !== null && search !== undefined && search.trim() !== "") return search.trim();
  let path: string;
  try {
    path = new URL(liveUrl).pathname;
  } catch {
    return liveUrl;
  }
  const last = path.split("/").filter((part) => part !== "").at(-1);
  return last === undefined ? new URL(liveUrl).hostname : decodeURIComponent(last).replace(/[-_]+/g, " ");
}
