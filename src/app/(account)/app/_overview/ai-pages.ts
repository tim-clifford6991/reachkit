// SPEC §4 (plate O3) — each live page an AI app read in 28 days (the tile's figure) or whose own question was asked: the
// question, what the answers did with it over the window, and one mark per engine. Pure; the mentions beneath the tile
// are `aiAnswersOf` over the site's tracked questions, one that names the site left out.
import { pageLadderOf } from "@/lib/measure/page-ladder";
import { addressOf, type PlaceReport } from "@/lib/measure/page-reading";
import type { PublishedPage } from "@/lib/measure/published";
import type { AnswerEngine } from "@/lib/opportunities/types";
import type { GeneratedText } from "@/lib/presentation/generated";
import type { AnswerQuestion } from "./answers-model";
import { bestMark, enginesAsked, MARK_RANK, type AiMark } from "./ai-mark";
import { inAiWindow, liveAt, namesSite, readRowsOf, type AiWindow, type TilePage, type TilePass } from "@/lib/measure/results";

export interface AiPageRow {
  id: string;
  title: string;
  titleLabel?: string;
  href: string | null;
  address: string;
  /** The page's own question as the pass asked it; `null` where the pass kept none for its address. */
  question: AnswerQuestion | null;
  /** What the answers did with it over the window; "unchecked" where an AI app read it but its question was not asked. */
  mark: AiMark;
  /** An AI app read it in 28 days, whatever the answers did with it. */
  read: boolean;
}

export interface AiPages {
  rows: readonly AiPageRow[];
  /** The weeks every count here and on the tile is read over. */
  weeks: number;
}

/** The window's pages and those an AI app read (`read`, publication ids), one row per address; `null` where there are none. */
export function aiPagesFor(all: readonly PublishedPage[], pageQuestions: readonly AnswerQuestion[], now: Date, window: AiWindow, read: readonly string[]): AiPages | null {
  const asked = new Set(window.asked);
  const opened = new Set(read);
  const one = new Map<string, PublishedPage>();
  for (const page of all) {
    const address = page.url === null ? null : addressOf(page.url);
    if (address !== null && page.publishedAt <= now && (asked.has(address) || opened.has(page.id)) && !one.has(address)) one.set(address, page);
  }
  if (one.size === 0) return null;
  const answered = new Set(window.answered);
  const linked = new Set(window.linked);
  const mentioned = new Set(window.mentioned);
  const ladder = pageLadderOf([...one.values()], now);
  const byAddress = new Map(pageQuestions.flatMap((q) => (q.page === null ? [] : [[addressOf(q.page.url), q] as const])));
  const rows = [...one].map(([address, page]): AiPageRow => {
    const row = ladder?.rows.find((r) => r.id === page.id);
    return {
      id: page.id,
      title: page.title,
      ...(page.titleLabel === undefined ? {} : { titleLabel: page.titleLabel }),
      href: row?.href ?? null,
      address,
      question: byAddress.get(address) ?? null,
      mark: linked.has(address) ? "links" : mentioned.has(address) ? "mentions" : answered.has(address) ? "none" : asked.has(address) ? "no_answer" : "unchecked",
      read: opened.has(page.id),
    };
  });
  return { rows, weeks: window.weeks };
}

/** One page question on the AI tile's detail: its marks are each engine's best over the window. */
export interface AiQuestionRow {
  page: AiPageRow;
  wording: GeneratedText | null;
  search: string;
  /** `null` where the page was read but no engine was read for its question. */
  lastAsked: Date | null;
  marks: Readonly<Partial<Record<AnswerEngine, AiMark>>>;
  best: AiMark;
  /** The rivals the latest answers named; `null` where their text was not read, which is not "no one". */
  rivals: readonly string[] | null;
}

export interface AiQuestions {
  /** The engines the window's questions were asked of, in the plate's column order. */
  engines: readonly AnswerEngine[];
  rows: readonly AiQuestionRow[];
  weeks: number;
  checkedAt: Date | null;
}

type Row = NonNullable<PlaceReport["pageQuestions"]>["rows"][number];
type Cell = Row["cell"];
type Asked = { engine: string; cell: Cell; rivals?: readonly string[] };

const ENGINE_ORDER: readonly AnswerEngine[] = ["chatgpt", "ai_overview", "ai_mode"];

// A row stored before per-engine cells carries the AI Overview's cell alone.
const cellsOf = (row: Row): readonly Asked[] => (row.engines.length === 0 ? [{ engine: "ai_overview", cell: row.cell }] : (row.engines as readonly Asked[]));

function markOf(cell: Cell, address: string): AiMark {
  if (cell.kind !== "answered") return cell.kind === "no_answer" ? "no_answer" : "unchecked";
  if ((cell.ownUrls ?? []).some((url) => addressOf(url) === address)) return "links";
  return namesSite(cell) ? "mentions" : "none";
}

/** The AI tile's detail: one row per page the tile counts, with each engine's best mark over the window's passes that read a page question.
 *  A pass's answers are read under the version live at the address then, as `aiWindowOf` reads them, so an updated page keeps its earlier ones. */
export function aiQuestionsOf(pages: AiPages | null, passes: readonly TilePass[], versions: readonly TilePage[]): AiQuestions | null {
  const sorted = [...passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  const week = sorted.at(-1)?.weekStart;
  if (pages === null) return null;
  const inWindow = week === undefined ? [] : sorted.filter((pass) => inAiWindow(pass, week) && readRowsOf(pass).length > 0);
  const asked = inWindow.flatMap((pass) => readRowsOf(pass).map((row) => ({ engines: cellsOf(row) })));
  const measured = enginesAsked(asked);
  const engines = ENGINE_ORDER.filter((engine) => measured.includes(engine));
  const live = new Map(inWindow.map((pass) => [pass, liveAt(versions, Date.parse(pass.at))]));
  const rows = pages.rows.flatMap((page): AiQuestionRow[] => {
    const weeks = new Map<string, AiMark[]>();
    let latest: { at: Date; row: Row } | null = null;
    for (const pass of inWindow) {
      const version = live.get(pass)?.get(page.address)?.id;
      for (const row of readRowsOf(pass).filter((r) => r.publicationId === version)) {
        latest = { at: new Date(pass.at), row };
        for (const { engine, cell } of cellsOf(row)) weeks.set(engine, [...(weeks.get(engine) ?? []), markOf(cell, page.address)]);
      }
    }
    if (latest === null) return page.mark === "unchecked" ? [{ page, wording: null, search: page.question?.search ?? page.title, lastAsked: null, marks: {}, best: "unchecked", rivals: null }] : [];
    const marks = Object.fromEntries(engines.map((engine) => [engine, bestMark(weeks.get(engine) ?? [])]));
    const read = cellsOf(latest.row).filter((cell) => cell.rivals !== undefined);
    const stored = (latest.row.question as { wording?: GeneratedText }).wording;
    return [
      {
        page,
        wording: page.question?.wording ?? stored ?? null,
        search: page.question?.search ?? latest.row.question.search,
        lastAsked: latest.at,
        marks,
        best: bestMark(Object.values(marks)),
        rivals: read.length === 0 ? null : [...new Set(read.flatMap((cell) => cell.rivals!))],
      },
    ];
  });
  // The pages the tile counts first. Stable: pages alike in both keep the tiles' order.
  rows.sort((a, b) => Number(b.page.read) - Number(a.page.read) || MARK_RANK[a.best] - MARK_RANK[b.best]);
  return { engines, rows, weeks: pages.weeks, checkedAt: inWindow.length === 0 ? null : new Date(inWindow.at(-1)!.at) };
}
