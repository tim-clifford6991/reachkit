// DESIGN *Pages Live detail* (plate O2) — every page the Pages Live tile counts, most visits first: when it went
// live, its place on Google, its AI mark over the window, its visits and label, and a link to its own screen. Every row is the tile's.
import type React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ANSWER_RATE_WEEKS } from "@/lib/config/constants";
import { copy, wordsOf } from "@/lib/presentation/copy";
import { addressOf } from "@/lib/measure/page-reading";
import type { PublishedPage } from "@/lib/measure/published";
import { formatCount, formatDate, formatShortDay } from "../_shell/format";
import type { AiMark } from "./ai-mark";
import type { AiQuestionRow, AiQuestions } from "./ai-pages";
import { Mark, Question, Unasked } from "./AiTab";
import { rowClass } from "./frame";
import { Dash } from "./GoogleTab";
import type { GoogleSearch } from "./google-pages";
import { googleWords } from "./place-words";
import { PhoneRow } from "./PhoneRow";
import { ShowAll } from "./ShowAll";
import type { TilesView } from "./tiles-build";
import type { Label } from "@/lib/opportunities/verdicts/types";
import { verdict } from "@/lib/opportunities/verdicts/verdict";
import { addDays, localDay } from "@/lib/scan/weekly/week";
import { LABEL_KEYS, LabelBadge } from "../_shell/verdict";

const INK = "text-base-content/70";

interface LiveRow {
  page: PublishedPage;
  href: string | null;
  /** The search its place is read on; `null` where none is stored. */
  search: string | null;
  google: string;
  mark: AiMark;
  /** Its question as last read in the window; `null` where it was not. */
  asked: AiQuestionRow | null;
  /** An AI app fetched it in 28 days. */
  read: boolean;
  /** Live since the newest pass, so the next one asks its question. */
  isNew: boolean;
  /** Its visits over 28 days; `null` where none is counted and no full day has been, never 0. */
  visits: number | null;
  /** `null` for a page with no reading: no badge is drawn. */
  label: Label | null;
}

/** The tile's own rows; a page with no reading in the window says so, never "none". Its Google line is the On Google list's. */
export function liveRowsOf(view: TilesView & { questions: AiQuestions | null; search: GoogleSearch }, due: Date, timeZone: string): LiveRow[] {
  const google = new Map(view.google.rows.map((row) => [row.id, row]));
  const searches = new Map([...view.search.on, ...view.search.notYet].map((row) => [row.page.id, row.search]));
  const byId = new Map(view.pages.pages.map((page) => [page.id, page]));
  const marks = new Map<string, AiMark>();
  for (const row of view.ai?.rows ?? []) {
    const url = byId.get(row.id)?.url ?? null;
    if (url !== null) marks.set(addressOf(url), row.mark);
  }
  const asked = new Map((view.questions?.rows ?? []).filter((row) => row.lastAsked !== null).map((row) => [row.page.address, row]));
  const read = new Set(view.visits?.aiRead ?? []);
  return view.pages.pages.map((page): LiveRow => {
    const address = page.url === null ? null : addressOf(page.url);
    const reading = page.reading ?? null;
    const row = google.get(page.id);
    const found = reading?.reached.found;
    // Visits are counted by UTC day, so the first full one is the day after it went live.
    const counted = addDays(localDay(page.publishedAt, "UTC"), 2) <= localDay(view.now, "UTC");
    const words = row === undefined
      ? copy("overview.google.line.unchecked", { date: formatShortDay(due, timeZone) })
      : row.state.checked && !row.state.on && found !== undefined
        ? copy("overview.pages.crawled", { date: formatShortDay(new Date(found), timeZone) })
        : googleWords(reading, row.state, row.line.kind === "flat" ? row.line.weeks : 2, row.takesTurns ? null : formatShortDay(due, timeZone));
    return {
      page,
      href: page.draftId === undefined ? null : `/app/draft/${page.draftId}`,
      search: searches.get(page.id) ?? null,
      google: words,
      mark: (address === null ? undefined : marks.get(address)) ?? "unchecked",
      asked: (address === null ? undefined : asked.get(address)) ?? null,
      read: read.has(page.id),
      isNew: row?.isNew ?? true,
      visits: view.visits?.pages[page.id] ?? (view.visits !== null && counted ? 0 : null),
      label: reading === null ? null : verdict(reading, view.now),
    };
  });
}

/** How many of the live pages the newest pass read AI answers for, and its day; `null` where that is none or all. */
export function askedOf(view: { questions: AiQuestions | null }, live: number): { n: number; at: Date } | null {
  const at = view.questions?.checkedAt ?? null;
  const n = at === null ? 0 : view.questions!.rows.filter((row) => row.lastAsked?.getTime() === at.getTime()).length;
  return at === null || n === 0 || n >= live ? null : { n, at };
}

/** The day the latest weekly reading reached a live page. */
export function checkedOf(view: TilesView): Date | null {
  const at = view.pages.pages.flatMap((page) => (page.reading == null ? [] : [Date.parse(page.reading.at)]));
  return at.length === 0 ? null : new Date(Math.max(...at));
}

function Title(p: { page: PublishedPage; label: Label | null }): React.JSX.Element {
  return (
    <>
      <span className="line-clamp-2 font-semibold" title={p.page.title}>
        {p.page.title}
      </span>
      {p.label === null ? null : <LabelBadge label={p.label} className="badge-sm w-fit" words={wordsOf(LABEL_KEYS)} />}
    </>
  );
}

/** The page's own question in AI answers; one that did not name the site says which question it was and when. */
function Answers(p: { row: LiveRow; due: string; timeZone: string; shown?: string | null }): React.JSX.Element {
  const { mark, asked, read, isNew } = p.row;
  if (mark === "unchecked") return <Unasked read={read} isNew={isNew} due={p.due} />;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <Mark mark={mark} />
      {asked === null || mark === "links" || mark === "mentions" ? null : (
        <span className="text-xs">
          <Question row={asked} timeZone={p.timeZone} shown={p.shown} />
        </span>
      )}
    </span>
  );
}

export function LivePages(p: { rows: readonly LiveRow[]; all: boolean; due: Date; timeZone: string }): React.JSX.Element {
  const { rows, all, timeZone } = p;
  const due = formatShortDay(p.due, timeZone);
  const scroll = all ? { tabIndex: 0, "aria-label": copy("overview.pages.all.label") } : {};
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid="live-pages">
      <div className={`hidden min-w-0 overflow-x-auto md:block ${all ? "lg:max-h-[60vh] lg:overflow-y-auto" : ""}`} {...scroll}>
        <table className="table table-sm">
          <caption className="sr-only">{copy("overview.pages.caption")}</caption>
          <thead className={INK}>
            <tr>
              <th scope="col" className="w-[44%]">{copy("overview.pages.col.page")}</th>
              <th scope="col">{copy("overview.pages.col.live")}</th>
              <th scope="col">{copy("overview.pages.col.google")}</th>
              <th scope="col" className="min-w-44 whitespace-normal">{copy("overview.pages.col.ai", { weeks: formatCount(ANSWER_RATE_WEEKS) })}</th>
              <th scope="col" className="text-end">{copy("pages.visits.col")}</th>
              <th scope="col">
                <span className="sr-only">{copy("overview.pages.open")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.page.id} className={rowClass(i, all, true)} data-testid="live-page">
                <td>
                  <span className="flex min-w-0 flex-col">
                    <Title page={row.page} label={row.label} />
                    {row.page.url === null ? null : <span className={`font-mono text-sm break-all ${INK}`}>{row.page.url}</span>}
                  </span>
                </td>
                <td className="font-mono whitespace-nowrap">{formatDate(row.page.publishedAt, timeZone)}</td>
                <td>{row.google}</td>
                <td>
                  <Answers row={row} due={due} timeZone={timeZone} />
                </td>
                <td className="num text-end">{row.visits === null ? <Dash sr={copy("pages.visits.early.sr")} /> : formatCount(row.visits)}</td>
                <td>
                  {row.href === null ? null : (
                    <Link
                      className="btn btn-ghost btn-sm min-h-11"
                      href={row.href}
                      aria-label={copy("overview.pages.open.name", { title: row.page.title })}
                    >
                      {copy("overview.pages.open")}
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="list min-w-0 md:hidden" aria-label={copy("overview.pages.caption")}>
        {rows.map((row, i) => (
          <PhoneRow key={row.page.id} href={row.href} className={rowClass(i, all)} testId="live-page-card">
            <Title page={row.page} label={row.label} />
            {row.search === null ? null : <span className="font-mono text-sm break-words">{row.search}</span>}
            <span className="text-sm">{row.google}</span>
            <span className="text-sm">
              {row.visits === null ? (
                <>
                  <span aria-hidden>{copy("pages.visits.n", { n: copy("unmeasured.dash") })}</span>
                  <span className="sr-only">{copy("pages.visits.early.sr")}</span>
                </>
              ) : row.visits === 1 ? copy("pages.visits.n.one") : copy("pages.visits.n", { n: formatCount(row.visits) })}
            </span>
            <Answers row={row} due={due} timeZone={timeZone} shown={row.search} />
          </PhoneRow>
        ))}
      </ul>
      <div className="flex min-w-0 flex-col items-center gap-2 p-3 text-center">
        <Suspense fallback={null}>
          <ShowAll total={rows.length} label={copy("overview.detail.show-all.pages", { n: formatCount(rows.length) })} />
        </Suspense>
        <p className={`text-sm ${INK}`}>{copy("overview.pages.foot")}</p>
      </div>
    </section>
  );
}
