// DESIGN *Pages Live detail* (plate O2) — every page the Pages Live tile counts, newest first: when it went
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
import { googleWords } from "./place-words";
import { PhoneRow } from "./PhoneRow";
import { ShowAll } from "./ShowAll";
import type { TilesView } from "./tiles-build";
import type { Label } from "@/lib/opportunities/verdicts/types";
import { verdict } from "@/lib/opportunities/verdicts/verdict";
import { LABEL_KEYS, LabelBadge } from "../_shell/verdict";

const INK = "text-base-content/70";

interface LiveRow {
  page: PublishedPage;
  href: string | null;
  google: string;
  mark: AiMark;
  /** Its question as last asked in the window; `null` where it was not. */
  asked: AiQuestionRow | null;
  /** Its question was asked in the window, whether or not an answer was read. */
  tried: boolean;
  /** An AI app fetched it in 28 days. */
  read: boolean;
  /** Live since the newest pass, so the next one asks its question. */
  isNew: boolean;
  /** Its visits over 28 days; `null` where they were not read, never 0. */
  visits: number | null;
  /** `null` for a page with no reading: no badge is drawn. */
  label: Label | null;
}

/** The tile's own rows; a page no question was asked for in the window says so, never "none". Its Google line is the On Google list's. */
export function liveRowsOf(view: TilesView & { questions: AiQuestions | null }, due: Date, timeZone: string): LiveRow[] {
  const google = new Map(view.google.rows.map((row) => [row.id, row]));
  const unread = view.tiles.find((tile) => tile.key === "google")?.change?.kind === "unread";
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
    const words = unread
      ? copy("overview.tile.change.unread", { what: copy("overview.tile.short.google") })
      : row === undefined
        ? copy("overview.google.line.unchecked", { date: formatShortDay(due, timeZone) })
        : row.state.checked && !row.state.on && found !== undefined
          ? copy("overview.pages.crawled", { date: formatShortDay(new Date(found), timeZone) })
          : googleWords(reading, row.state, row.line.kind === "flat" ? row.line.weeks : 2, row.takesTurns ? null : formatShortDay(due, timeZone));
    return {
      page,
      href: page.draftId === undefined ? null : `/app/draft/${page.draftId}`,
      google: words,
      mark: (address === null ? undefined : marks.get(address)) ?? "unchecked",
      asked: (address === null ? undefined : asked.get(address)) ?? null,
      tried: address !== null && view.tried.has(address),
      read: read.has(page.id),
      isNew: row?.isNew ?? true,
      visits: view.visits !== null ? (view.visits.pages[page.id] ?? 0) : null,
      label: reading === null ? null : verdict(reading, view.now),
    };
  });
}

/** How many of the live pages the newest pass asked about, and its day; `null` where it asked about none or all. */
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
      {p.page.url === null ? null : <span className={`font-mono text-sm break-all ${INK}`}>{p.page.url}</span>}
    </>
  );
}

/** The page's own question in AI answers; one that did not name the site says which question it was and when. */
function Answers(p: { row: LiveRow; due: string; timeZone: string }): React.JSX.Element {
  const { mark, asked, tried, read, isNew } = p.row;
  if (mark === "unchecked" && asked === null && !tried) return <Unasked read={read} isNew={isNew} due={p.due} />;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <Mark mark={mark} />
      {asked === null || mark === "links" || mark === "mentions" ? null : (
        <span className="text-xs">
          <Question row={asked} timeZone={p.timeZone} />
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
                  </span>
                </td>
                <td className="font-mono whitespace-nowrap">{formatDate(row.page.publishedAt, timeZone)}</td>
                <td>{row.google}</td>
                <td>
                  <Answers row={row} due={due} timeZone={timeZone} />
                </td>
                <td className="num text-end">{row.visits === null ? "—" : formatCount(row.visits)}</td>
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
            <span className="text-sm">
              {copy("overview.pages.live", { date: formatDate(row.page.publishedAt, timeZone), place: row.google })}
            </span>
            {row.visits === null ? null : <span className="text-sm">{row.visits === 1 ? copy("pages.visits.n.one") : copy("pages.visits.n", { n: formatCount(row.visits) })}</span>}
            <Answers row={row} due={due} timeZone={timeZone} />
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
