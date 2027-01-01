// DESIGN *Pages* — `/app/pages` as plain rows and cards: every figure is `resultsOf`'s, every sentence is written here, and the
// browser only sorts, filters, searches and opens them. Pure: the tiles' own model in, the screen's words out.
import { ANSWER_RATE_WEEKS } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { renderQuestion } from "@/lib/presentation/generated";
import { ownCased } from "@/lib/presentation/page-title";
import type { Label } from "@/lib/opportunities/verdicts/types";
import type { PageResult, Tile, TileKey, TileWeek } from "@/lib/measure/results";
import { besideWords, lineWords, reasonWords, type Said } from "@/lib/measure/results-words";
import type { GrowthWeek } from "@/ui/charts/GrowthLine";
import { formatCount, formatDayMonth, formatShortDay } from "@/lib/presentation/format";
import type { AiMark } from "./ai-mark";
import type { AiQuestionRow } from "./ai-pages";
import type { PageColumn } from "./frame";
import type { GooglePageRow } from "./google-pages";
import { googleWords } from "./place-words";
import type { AccountTiles } from "./tiles-provider";
import { trendWeeks } from "./trend";

type Weeks = readonly [GrowthWeek, ...GrowthWeek[]];

/** One figure: what it sorts by, and how it reads. `none` is why it is a dash, said to a screen reader. */
export interface PageCell {
  v: number | null;
  text: string;
  none?: string;
}

export interface PageRowView {
  id: string;
  title: string;
  label: Label | null;
  /** On Google, not yet, or `null` where not checked. */
  google: boolean | null;
  state: string;
  cells: Readonly<Record<PageColumn, PageCell>>;
  /** Impressions against the Monday check before; none where nothing compares or nothing moved. */
  change: { up: boolean; text: string; said: string } | null;
  /** Its 28 days at each Monday; `null` where no week was read, and `googleLine` stands instead. */
  weeks: Weeks | null;
  googleLine: string;
  searches: readonly { query: string; shown: string; place: string }[];
  noSearches: string;
  sources: readonly { name: string; n: number; text: string }[] | null;
  /** What AI apps and answers did with it, a line each. */
  answers: readonly string[];
  href: string | null;
  url: string | null;
}

export interface PageCard {
  key: "impressions" | "clicks" | "visits" | "read-by-ai";
  name: string;
  figure: string | null;
  line: string | null;
  /** A phone's figure is read against the live pages in place of the line. */
  of: string | null;
  change: { up: boolean; text: string } | null;
  weeks: Weeks | null;
}

export interface PagesView {
  live: string;
  /** When Google was checked or first will be; `null` where a status line dates it. */
  google: string | null;
  cards: readonly PageCard[];
  rows: readonly PageRowView[];
  totals: Readonly<Partial<Record<PageColumn, string>>>;
  /** The two windows the figures are read over; empty before Google's first. */
  foot: string;
}

const dash = (): string => copy("unmeasured.dash");
const cell = (v: number | null, none: CopyKey): PageCell => (v === null ? { v, text: dash(), none: copy(none) } : { v, text: formatCount(v) });

/** A line needs two readings: one alone is the figure beside it. */
const weeksOf = (line: readonly TileWeek[], week: string): Weeks | null => (line.filter((point) => point.read).length > 1 ? trendWeeks(line, week) : null);

const MARKED = {
  links: "pages.answer.links",
  mentions: "pages.answer.mentions",
  none: "pages.answer.none",
  no_answer: "pages.answer.no-answer",
} as const satisfies Partial<Record<AiMark, CopyKey>>;

/** What the answers to the page's own question did with it; a question's wording never stands without the search it came from. */
function answersOf(row: PageResult, asked: AiQuestionRow | null, title: string, due: string | null, timeZone: string): string[] {
  const read = row.readByAi === true ? [copy("pages.answer.read")] : [];
  if (asked === null || asked.lastAsked === null || asked.best === "unchecked")
    return [...read, due === null ? copy("pages.answer.unasked", { weeks: formatCount(ANSWER_RATE_WEEKS) }) : copy("pages.answer.due", { date: due })];
  const date = formatShortDay(asked.lastAsked, timeZone);
  if (asked.wording === null || asked.wording.text === asked.search) return [...read, copy(MARKED[asked.best], { question: asked.search }), copy("pages.answer.asked", { date })];
  const [question, from] = renderQuestion({ wording: asked.wording, provenance: copy("pages.answer.asked.from", { date, search: asked.search }) });
  return [...read, copy(MARKED[asked.best], { question: ownCased(question.text, [title]) }), from.text];
}

function stateOf(google: GooglePageRow | undefined, due: string): string {
  if (google?.state.checked !== true) return google?.undated === true ? copy("overview.google.line.unread") : copy("pages.state.due", { date: due });
  return copy(google.state.on ? "overview.tile.google.name" : "pages.state.not-yet");
}

function changeOf(row: PageResult): PageRowView["change"] {
  const { change } = row;
  if (change?.kind !== "up" && change?.kind !== "down") return null;
  const n = formatCount(change.n);
  const up = change.kind === "up";
  return { up, text: `${up ? "+" : "−"}${n}`, said: copy(up ? "overview.tile.change.up" : "overview.tile.change.down", { n }) };
}

function rowsOf(tiles: AccountTiles, due: string, timeZone: string): PageRowView[] {
  const pages = new Map(tiles.pages.pages.map((page) => [page.id, page]));
  const google = new Map(tiles.google.rows.map((row) => [row.id, row]));
  const asked = new Map((tiles.questions?.rows ?? []).map((row) => [row.page.id, row]));
  return tiles.results.rows.map((row): PageRowView => {
    const page = pages.get(row.id);
    const on = google.get(row.id);
    const title = page?.title ?? "";
    const checked = on?.state.checked === true;
    return {
      id: row.id,
      title,
      label: checked ? on.label : null,
      google: checked ? on.state.on : null,
      state: stateOf(on, due),
      cells: {
        impressions: cell(row.impressions, "overview.google.unmeasured.sr"),
        clicks: cell(row.clicks, "overview.google.unmeasured.sr"),
        place: cell(on?.place ?? null, !checked ? "overview.google.unmeasured.sr" : on.state.on ? "pages.place.none.sr" : "pages.state.not-yet"),
        // Read, but the page has had no full day: not yet, where a figure nobody read is a dash.
        visits: row.visits === null && tiles.results.totals.visits !== null ? { v: null, text: copy("pages.read.not-yet"), none: copy("pages.visits.early.sr") } : cell(row.visits, "overview.google.unmeasured.sr"),
        "read-by-ai": row.readByAi === null ? cell(null, "overview.google.unmeasured.sr") : { v: Number(row.readByAi), text: copy(row.readByAi ? "pages.read.yes" : "pages.read.not-yet") },
        published: { v: row.published.getTime(), text: formatDayMonth(row.published, timeZone) },
        updated: row.updated === null ? { v: null, text: dash(), none: copy("pages.updated.none.sr") } : { v: row.updated.getTime(), text: formatDayMonth(row.updated, timeZone) },
      },
      change: changeOf(row),
      weeks: weeksOf(row.line, tiles.week),
      googleLine: on === undefined ? copy("overview.google.line.unchecked", { date: due }) : googleWords(on, due, timeZone),
      searches: row.searches.map(({ query, impressions, position }) => ({ query, shown: formatCount(impressions), place: formatCount(Math.round(position)) })),
      noSearches: copy(checked ? "pages.searches.none" : "pages.searches.none.first", { date: due }),
      sources:
        row.bySource === null
          ? null
          : ([["pages.source.google", row.bySource.google], ["pages.source.other", row.bySource.other], ["pages.source.ai", row.bySource.ai]] as const).map(([name, n]) => ({ name: copy(name), n, text: formatCount(n) })),
      answers: answersOf(row, asked.get(row.id) ?? null, title, on?.isNew === false ? null : due, timeZone),
      href: page?.draftId === undefined ? null : `/app/draft/${page.draftId}`,
      url: page?.url ?? null,
    };
  });
}

function cardsOf(tiles: AccountTiles, due: Date, timeZone: string): PageCard[] {
  const { totals } = tiles.results;
  const format = { count: formatCount, day: (at: Date) => formatShortDay(at, timeZone) };
  const say = (said: Said | null | undefined): string | null => (said == null ? null : copy(said.text, said.vars));
  const tile = (key: TileKey): Tile | undefined => tiles.tiles.find((t) => t.key === key);
  const [google, visits, ai] = [tile("google"), tile("visits"), tile("ai")];
  const days = { due, goLive: null };
  // Why Google has no numbers yet, and the day of the first where it is known.
  const start = google?.shown?.kind === "waiting" ? google.shown.start : null;
  const waits =
    google === undefined || totals.impressions !== null
      ? null
      : start !== null
        ? copy("pages.card.first", { date: formatShortDay(new Date(`${start}T12:00:00Z`), "UTC") })
        : copy(google.shown?.kind === "no-console" ? "overview.tile.google.no-console" : "overview.tile.google.not-in");
  const moved = totals.change?.kind === "up" || totals.change?.kind === "down" ? totals.change : null;
  const since = visits?.of.kind === "window" && visits.of.since !== null;
  const card = (key: PageCard["key"], name: CopyKey, n: number | null, line: string | null, series: readonly TileWeek[]): PageCard => ({ key, name: copy(name), figure: n === null ? null : formatCount(n), line, of: null, change: null, weeks: weeksOf(series, tiles.week) });
  return [
    {
      ...card("impressions", "pages.col.impressions", totals.impressions, waits ?? copy("pages.card.impressions"), totals.line),
      change: moved === null ? null : { up: moved.kind === "up", text: copy(moved.kind === "up" ? "pages.card.up" : "pages.card.down", { n: formatCount(moved.n) }) },
    },
    card("clicks", "pages.col.clicks", totals.clicks, waits ?? copy("pages.card.clicks"), totals.clicksLine),
    card(
      "visits",
      "overview.tile.visits.name",
      visits?.n ?? null,
      visits === undefined ? null : visits.fromGoogle ? say(lineWords(visits, days, format)[0]) : since ? copy("pages.card.visits.first") : say(besideWords(visits, format) ?? reasonWords(visits, days, format)),
      visits?.series ?? []
    ),
    {
      ...card("read-by-ai", "overview.tile.ai.name", ai?.n ?? null, ai === undefined ? null : say(besideWords(ai, format) ?? reasonWords(ai, days, format)), ai?.series ?? []),
      of: ai?.n == null ? null : copy("pages.card.of", { m: formatCount(tiles.results.rows.length) }),
    },
  ];
}

/** The day the latest weekly reading reached a live page. */
function checkedOf(tiles: AccountTiles): Date | null {
  const at = tiles.pages.pages.flatMap((page) => (page.reading == null ? [] : [Date.parse(page.reading.at)]));
  return at.length === 0 ? null : new Date(Math.max(...at));
}

/** `unread`: this week's Google check did not finish, which the route's own line dates. */
export function pagesViewOf(tiles: AccountTiles, nextDueOn: Date, timeZone: string, unread: boolean): PagesView {
  const due = formatShortDay(nextDueOn, timeZone);
  const { rows, totals } = tiles.results;
  const fresh = tiles.tiles.find((tile) => tile.key === "pages")?.fresh ?? 0;
  const at = checkedOf(tiles);
  const checked = at === null ? null : formatShortDay(at, timeZone);
  const m = formatCount(rows.length);
  const gone = { k: formatCount(totals.gone ?? 0), n: formatCount(totals.visits ?? 0) };
  return {
    live: fresh > 0 && fresh < rows.length ? copy("pages.head.live.new", { m, n: formatCount(fresh) }) : copy("pages.head.live", { m }),
    google: rows.length === 0 || unread ? null : checked === null ? copy("pages.head.first", { date: due }) : copy("pages.head.checked", { date: checked }),
    cards: cardsOf(tiles, nextDueOn, timeZone),
    rows: rowsOf(tiles, due, timeZone),
    totals: {
      impressions: totals.impressions === null ? dash() : formatCount(totals.impressions),
      clicks: totals.clicks === null ? dash() : formatCount(totals.clicks),
      visits: totals.visits === null ? dash() : formatCount(totals.visits - (totals.gone ?? 0)),
      "read-by-ai": totals.readByAi === null ? dash() : formatCount(totals.readByAi),
    },
    foot: [
      totals.impressions === null || checked === null ? null : copy("pages.foot.windows", { date: checked }),
      !totals.gone ? null : copy(totals.gone === 1 ? "pages.visits.gone.one" : "pages.visits.gone", gone),
    ]
      .filter((line) => line !== null)
      .join(" "),
  };
}
