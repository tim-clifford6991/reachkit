// Settings › Market, as one pure function: every line, count, label and date the tab draws, from stored reads.
// The cards render only from this, so a figure stated twice is computed once and cannot disagree with itself.
import { BATTERY } from "@/lib/config/constants";
import { nextDueAfter } from "@/lib/scan/weekly/week";
import { copy } from "@/lib/presentation/copy";
import { cutAtWord } from "@/lib/presentation/cut";
import type { BusinessItem, BusinessList, BusinessProfile } from "@/lib/site-profile/business/types";
import { COUNTRIES, LANGUAGES, localeFromKey } from "@/lib/locale/locales";
import { shownPlace } from "@/lib/locale/place";
import { formatShortDay, LOCALE } from "@/lib/presentation/format";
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
  | "audienceTerms" | "claims"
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
    domain: string;
    lines: Line[];
    /** Said under *Where you sell* and in its dialog where the city was looked up and not found. */
    unplaced: string | null;
    /** A saved change no pass has adopted yet, or `null`. */
    standing: string | null;
  } | null;
  voice: { lines: Line[] } | null;
  competitors: {
    count: string;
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
  business: { profile: BusinessProfile } | null;
  /** The declared answers, for the market card. */
  site: SettingsModel | null;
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

const clipped = (text: string): string => cutAtWord(text, LINE_CHARS);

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

function businessCard(input: BusinessScreenInput): BusinessScreen["business"] {
  if (input.site === null) return null;
  const { business } = input;
  const { market, locale, domain } = input.site;
  const pair = localeFromKey(locale.current);
  const where = [market.place === null ? copy("settings.market.place.none") : shownPlace(market.place), ...(pair === null ? [] : [COUNTRIES[pair.country].location, copy("settings.market.where.language", { language: LANGUAGES[pair.language].name })])];
  // Shown whole, since a cut takes the language, which comes last.
  const placed = where.filter((part) => part !== "").join(SEP);
  return {
    domain,
    lines: [
      { id: "category", label: copy("settings.market.your-market"), value: textValue(market.category), change: true },
      { id: "place", label: copy("settings.market.where"), value: { kind: "text", text: placed, full: placed }, change: true },
      ...(business === null ? [] : [readList(business.profile, "audienceTerms", copy("settings.business.audienceTerms"))]),
    ],
    unplaced: market.unplaced ? copy("settings.market.place.unplaced") : null,
    standing: market.unmeasured ? copy("settings.market.not-measured-yet") : null,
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
      ...(input.business === null ? [] : [readList(input.business.profile, "claims", copy("settings.business.claims"))]),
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
  const day = new Intl.DateTimeFormat(LOCALE, { timeZone: input.timeZone, weekday: "long" }).format(nextAt);
  const { concluded, competitors } = market.settings;
  const taken = competitors.length;
  return {
    count: copy("settings.competitors.count", { taken: String(taken), max: String(BATTERY.COMPETITORS_MAX) }),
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
