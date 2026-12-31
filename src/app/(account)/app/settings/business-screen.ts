// Settings › Your Business, as one pure function: every line, count, label and date the tab draws, from stored reads.
// The cards render only from this, so a figure stated twice is computed once and cannot disagree with itself.
import { BATTERY } from "@/lib/config/constants";
import { nextDueAfter } from "@/lib/scan/weekly/week";
import { copy } from "@/lib/presentation/copy";
import type { BusinessItem, BusinessList, BusinessProfile } from "@/lib/site-profile/business/types";
import { COUNTRIES, LANGUAGES, localeFromKey } from "@/lib/locale/locales";
import { shownPlace } from "@/lib/locale/place";
import { FOUNDER_QUESTIONS, type FounderAnswers, type KnowledgeBase } from "@/lib/site-profile/knowledge/types";
import { formatDate, formatShortDay, SHELL_LOCALE } from "../_shell/format";
import type { Half, MarketFigures } from "./market-figures";
import type { SettingsModel } from "./model";
import { WRITING_VOICE_OPTIONS } from "./voice-state";

/** A line's value: words, an address, a list's first two and how many more, or the quiet unread line. */
export type LineValue =
  | { kind: "text"; text: string; full: string }
  | { kind: "address"; text: string }
  | { kind: "list"; text: string; full: string; more: string | null }
  | { kind: "empty"; text: string };

export type LineId =
  | "products" | "audienceTerms" | "claims" | "asks" | "things"
  | "writing" | "vocabulary" | "never"
  | "category" | "place";

export interface Line {
  id: LineId;
  label: string;
  value: LineValue;
  /** Whether the line opens a dialog; a value ReachKit concludes alone has no Change. */
  change: boolean;
}

export interface CompetitorRow {
  domain: string;
  /** "n of m", or the not-checked word; `null` with `pending` while no scan has measured it. */
  google: string | null;
  ai: string | null;
  pending: string | null;
  /** The row's figures as one line, for the competitors dialog. */
  detail: string;
  addedByYou: boolean;
}

export interface BusinessScreen {
  business: {
    /** The address, and the site's own name where its pages gave one. */
    domain: string;
    name: string | null;
    buyers: Line[];
    /** Said under *Where you sell* and in its dialog where the city was looked up and not found. */
    unplaced: string | null;
    /** A saved change no pass has adopted yet, or `null`. */
    standing: string | null;
    /** What the website's reading said, `null` where it failed to load; `job` is drawn whole. */
    read: { job: LineValue; offer: Line[]; lastRead: string; readAt: Date | null } | null;
  } | null;
  voice: { lines: Line[] } | null;
  competitors: {
    count: string;
    taken: number;
    full: boolean;
    rows: CompetitorRow[];
    you: { google: string; ai: string; line: string };
    /** What one weekly check reads and when the next one is; the date alone where a figure could not be read. */
    checked: string;
    foot: string;
    none: string | null;
    leaders: string | null;
  } | null;
}

export interface BusinessScreenInput {
  now: Date;
  timeZone: string;
  business: { profile: BusinessProfile; knowledge: KnowledgeBase; answers?: FounderAnswers; empty: boolean } | null;
  /** The declared answers, for the business card. */
  site: { settings: SettingsModel; name: string | null } | null;
  market: {
    settings: SettingsModel;
    searches: number | null;
    questions: number | null;
    figures: MarketFigures;
    leaders: readonly string[];
  } | null;
  voice: SettingsModel | null;
}

/** Longest a line's words run before they end on "…"; the whole text stays on the value's `title`. */
const LINE_CHARS = 60;
const SEP = " · ";

function clipped(text: string): string {
  if (text.length <= LINE_CHARS) return text;
  const cut = text.slice(0, LINE_CHARS);
  const space = cut.lastIndexOf(" ");
  return `${(space > LINE_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const EMPTY: LineValue = { kind: "empty", text: copy("settings.line.empty") };
/** For a list the customer types: nothing was ever going to be read. */
const NONE_ADDED: LineValue = { kind: "empty", text: copy("settings.line.empty.added") };

export function textValue(text: string | null | undefined): LineValue {
  return text == null || text.trim() === "" ? EMPTY : { kind: "text", text: clipped(text), full: text };
}

export function listValue(items: readonly { text: string }[] | readonly string[], empty = EMPTY): LineValue {
  const texts = items.map((item) => (typeof item === "string" ? item : item.text));
  if (texts.length === 0) return empty;
  const first = texts.slice(0, 2).join(SEP);
  return {
    kind: "list",
    text: clipped(first),
    full: texts.join(SEP),
    more: texts.length > 2 ? copy("settings.line.more", { n: String(texts.length - 2) }) : null,
  };
}

function readList(profile: BusinessProfile, id: LineId & BusinessList, label: string): Line {
  return { id, label, value: listValue(profile.lists[id]), change: true };
}

function readHalf(business: NonNullable<BusinessScreenInput["business"]>, timeZone: string): NonNullable<BusinessScreen["business"]>["read"] {
  const { profile, knowledge } = business;
  const asked = knowledge.questions.length;
  const job = profile.job?.text ?? "";
  const offer: Line[] = [
    readList(profile, "products", copy("settings.business.products")),
    readList(profile, "claims", copy("settings.business.claims")),
    {
      id: "asks",
      label: copy("settings.knowledge.questions"),
      value: asked === 0 ? EMPTY : { kind: "text" as const, text: copy(asked === 1 ? "settings.business.asks.one" : "settings.business.asks.value", { n: String(asked) }), full: knowledge.questions.map((q) => q.text).join(SEP) },
      change: asked > 0,
    },
    { id: "things", label: copy("setup.business.questions"), value: listValue(FOUNDER_QUESTIONS.flatMap((question) => business.answers?.[question] ?? []), NONE_ADDED), change: true },
  ];
  const on = profile.readAt === null ? null : formatDate(profile.readAt, timeZone);
  const lastRead =
    on === null
      ? copy("settings.business.read-never")
      : profile.pagesRead === null
        ? copy("settings.business.read-at", { on })
        : copy("settings.business.read-line", { on, count: String(profile.pagesRead) });
  return {
    job: job !== "" ? { kind: "text", text: job, full: job } : business.empty && on === null ? { kind: "empty", text: copy("settings.business.unread") } : EMPTY,
    offer,
    lastRead,
    readAt: profile.readAt,
  };
}

function businessCard(input: BusinessScreenInput): BusinessScreen["business"] {
  if (input.site === null) return null;
  const { business } = input;
  const { market, locale, domain } = input.site.settings;
  const pair = localeFromKey(locale.current);
  const where = [market.place === null ? copy("settings.market.place.none") : shownPlace(market.place), ...(pair === null ? [] : [COUNTRIES[pair.country].location, copy("settings.market.where.language", { language: LANGUAGES[pair.language].name })])];
  // Shown whole, since a cut takes the language, which comes last.
  const placed = where.filter((part) => part !== "").join(SEP);
  return {
    domain,
    name: input.site.name,
    buyers: [
      { id: "category", label: copy("settings.market.your-market"), value: textValue(market.category), change: true },
      { id: "place", label: copy("settings.market.where"), value: { kind: "text", text: placed, full: placed }, change: true },
      ...(business === null ? [] : [readList(business.profile, "audienceTerms", copy("settings.business.audienceTerms"))]),
    ],
    unplaced: market.unplaced ? copy("settings.market.place.unplaced") : null,
    standing: market.unmeasured ? copy("settings.market.not-measured-yet") : null,
    read: business === null ? null : readHalf(business, input.timeZone),
  };
}

function voiceCard(input: BusinessScreenInput): BusinessScreen["voice"] {
  const settings = input.voice;
  if (settings === null) return null;
  const chosen = WRITING_VOICE_OPTIONS.find((option) => option.voice === settings.voice.writing);
  const words: readonly BusinessItem[] = input.business?.profile.lists.vocabulary ?? [];
  return {
    lines: [
      {
        id: "writing",
        label: copy("settings.voice.writing.label"),
        value: { kind: "text", text: copy(chosen?.key ?? "settings.voice.writing.unset"), full: copy(chosen?.key ?? "settings.voice.writing.unset") },
        change: true,
      },
      // Words you use is a business list; where that read failed the line says nothing was read rather than "none".
      { id: "vocabulary", label: copy("settings.business.vocabulary"), value: listValue(words), change: input.business !== null },
      { id: "never", label: copy("settings.voice.never-claim"), value: listValue(settings.doNotClaim, NONE_ADDED), change: true },
    ],
  };
}

function figure(half: Half): string {
  return half === null ? copy("settings.competitors.not-measured") : copy("settings.competitors.figure", { n: String(half.n), of: String(half.of) });
}

function you(figures: MarketFigures): { google: string; ai: string; line: string } {
  const google = figure(figures.you.google);
  const ai = figure(figures.you.ai);
  return { google, ai, line: copy("settings.competitors.you.line", { google, ai }) };
}

function competitorsCard(input: BusinessScreenInput): BusinessScreen["competitors"] {
  const market = input.market;
  if (market === null) return null;
  // The one next check every dated line on the card names: the product's own weekly pass, in the site's zone.
  const nextAt = nextDueAfter({ at: input.now, zone: input.timeZone });
  const nextDay = formatShortDay(nextAt, input.timeZone);
  const day = new Intl.DateTimeFormat(SHELL_LOCALE, { timeZone: input.timeZone, weekday: "long" }).format(nextAt);
  const { concluded, competitors } = market.settings;
  const taken = competitors.length;
  return {
    count: copy("settings.competitors.count", { taken: String(taken), max: String(BATTERY.COMPETITORS_MAX) }),
    taken,
    full: taken >= BATTERY.COMPETITORS_MAX,
    rows: competitors.map((domain) => {
      const figures = market.figures.cards[domain] ?? null;
      const pending = figures === null ? copy("settings.competitors.measured-from", { date: nextDay }) : null;
      const google = figures === null ? null : figure(figures.google);
      const ai = figures === null ? null : figure(figures.ai);
      return {
        domain,
        google,
        ai,
        pending,
        detail: pending ?? copy("settings.competitors.row", { google: google!, ai: ai! }),
        // With no stored conclusion nobody can say who added it.
        addedByYou: concluded !== null && concluded.reasons[domain] === undefined,
      };
    }),
    you: you(market.figures),
    checked:
      market.searches === null || market.questions === null
        ? copy("settings.market.next", { date: nextDay })
        : copy("settings.competitors.checked", { day, searches: String(market.searches), questions: String(market.questions), date: nextDay }),
    foot: copy(concluded?.rivalsOverridden === true ? "settings.competitors.overridden" : "settings.competitors.concluded"),
    none: taken === 0 ? copy("settings.competitors.none-yet") : null,
    leaders: market.leaders.length === 0 ? null : copy("settings.competitors.leaders", { names: market.leaders.join(", ") }),
  };
}

export function businessScreen(input: BusinessScreenInput): BusinessScreen {
  return { business: businessCard(input), voice: voiceCard(input), competitors: competitorsCard(input) };
}
