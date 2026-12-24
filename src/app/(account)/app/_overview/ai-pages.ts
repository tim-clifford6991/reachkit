// SPEC §4 (plate O3) — each live page an AI app read in 28 days (the tile's figure) or whose own question was asked: the
// question, what the answers did with it over the window, and one mark per engine. Pure; the mentions beneath the tile
// are `aiAnswersOf` over the site's tracked questions, one that names the site left out.
import { pageLadderOf } from "@/lib/measure/page-ladder";
import { addressOf, type PlaceReport } from "@/lib/measure/page-reading";
import type { PublishedPage } from "@/lib/measure/published";
import type { GeneratedText } from "@/lib/presentation/generated";
import type { AnswerQuestion } from "./answers-model";
import { bestMark, type AiMark } from "./ai-mark";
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

/** One page's question and the best any engine's answer did with it over the window. */
export interface AiQuestionRow {
  page: AiPageRow;
  wording: GeneratedText | null;
  search: string;
  /** `null` where the page was read but no engine was read for its question. */
  lastAsked: Date | null;
  best: AiMark;
}

export interface AiQuestions {
  rows: readonly AiQuestionRow[];
}

type Row = NonNullable<PlaceReport["pageQuestions"]>["rows"][number];
type Cell = Row["cell"];
type Asked = { engine: string; cell: Cell };

// A row stored before per-engine cells carries the AI Overview's cell alone.
const cellsOf = (row: Row): readonly Asked[] => (row.engines.length === 0 ? [{ engine: "ai_overview", cell: row.cell }] : (row.engines as readonly Asked[]));

function markOf(cell: Cell, address: string): AiMark {
  if (cell.kind !== "answered") return cell.kind === "no_answer" ? "no_answer" : "unchecked";
  if ((cell.ownUrls ?? []).some((url) => addressOf(url) === address)) return "links";
  return namesSite(cell) ? "mentions" : "none";
}

/** One row per page the AI tile counts, with its best mark over the window's passes that read a page question.
 *  A pass's answers are read under the version live at the address then, as `aiWindowOf` reads them, so an updated page keeps its earlier ones. */
export function aiQuestionsOf(pages: AiPages | null, passes: readonly TilePass[], versions: readonly TilePage[]): AiQuestions | null {
  const sorted = [...passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  const week = sorted.at(-1)?.weekStart;
  if (pages === null) return null;
  const inWindow = week === undefined ? [] : sorted.filter((pass) => inAiWindow(pass, week) && readRowsOf(pass).length > 0);
  const live = new Map(inWindow.map((pass) => [pass, liveAt(versions, Date.parse(pass.at))]));
  const rows = pages.rows.flatMap((page): AiQuestionRow[] => {
    const marks: AiMark[] = [];
    let latest: { at: Date; row: Row } | null = null;
    for (const pass of inWindow) {
      const version = live.get(pass)?.get(page.address)?.id;
      for (const row of readRowsOf(pass).filter((r) => r.publicationId === version)) {
        latest = { at: new Date(pass.at), row };
        marks.push(...cellsOf(row).map(({ cell }) => markOf(cell, page.address)));
      }
    }
    if (latest === null) return page.mark === "unchecked" ? [{ page, wording: null, search: page.question?.search ?? page.title, lastAsked: null, best: "unchecked" }] : [];
    const stored = (latest.row.question as { wording?: GeneratedText }).wording;
    return [
      {
        page,
        wording: page.question?.wording ?? stored ?? null,
        search: page.question?.search ?? latest.row.question.search,
        lastAsked: latest.at,
        best: bestMark(marks),
      },
    ];
  });
  return { rows };
}
