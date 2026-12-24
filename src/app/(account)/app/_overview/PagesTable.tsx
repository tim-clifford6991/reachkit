// DESIGN *Pages* — the four cards and the one table they rank. The server sent every row and every word; sorting,
// filtering, searching and opening happen here, and only the ranking is in the address (`?rank=`).
"use client";

import type React from "react";
import { useState, useSyncExternalStore } from "react";
import { useQueryStates } from "nuqs";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, MousePointer2, MousePointerClick, Search, Sparkles, type LucideIcon } from "lucide-react";
import { fill, type Words } from "@/lib/presentation/copy/fill";
import { GrowthLine } from "@/ui/charts/GrowthLine";
import { IntentLink } from "../_shell/IntentLink";
import { LabelBadge, type LABEL_KEYS } from "../_shell/verdict";
import { FILTER_PILL, PAGE_COLUMNS, PAGE_RANK, PAGES_CARDS, rankOf, type PageColumn, type PageRank } from "./frame";
import { PageOpened, type OpenedKey } from "./PageOpened";
import type { PageCard, PageCell, PageRowView, PagesView } from "./pages-view";
import { COLUMN_KEY, RANK_KEY, type TableKey } from "./pages-words";

const INK = "text-base-content/70";
const ICON: Readonly<Record<PageCard["key"], LucideIcon>> = { impressions: Search, clicks: MousePointer2, visits: MousePointerClick, "read-by-ai": Sparkles };
/** The columns a group starts at: Google's, visits, AI, the dates. */
const GROUP: ReadonlySet<PageColumn> = new Set(["impressions", "visits", "read-by-ai", "published"]);
/** Fixed from 1280, so no column moves when a row opens or the ranking changes; each leaves room for the arrow. */
const WIDTH: Readonly<Record<PageColumn, string>> = {
  impressions: "xl:w-[10%]", clicks: "xl:w-[6.5%]", place: "xl:w-[7%]", visits: "xl:w-[6.2%]", "read-by-ai": "xl:w-[7.6%]", published: "xl:w-[8.4%]", updated: "xl:w-[8.6%]",
};
/** The two long heads stand on two lines in every state. */
const TWO_LINES: ReadonlySet<PageColumn> = new Set(["place", "read-by-ai"]);
const FILTERS = ["all", "on", "not-yet", "unchecked"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_KEY = { all: "pages.filter.all", on: "pages.filter.on", "not-yet": "pages.filter.not-yet", unchecked: "pages.filter.unchecked" } as const satisfies Record<Filter, TableKey>;
const PICKS: Readonly<Record<Filter, (row: PageRowView) => boolean>> = {
  all: () => true,
  on: (row) => row.google === true,
  "not-yet": (row) => row.google === false,
  unchecked: (row) => row.google === null,
};

export type PagesWords = Words<TableKey | OpenedKey | (typeof LABEL_KEYS)[number]>;

const never = (): (() => void) => () => undefined;

/** Best first, a figure not read last; pages alike keep the one order the server sent. A place is best when it is low. */
function ranked(rows: readonly PageRowView[], rank: PageRank, reversed: boolean): readonly PageRowView[] {
  if (rank === "impact") return rows;
  const sign = (rank === "place") === reversed ? -1 : 1;
  return [...rows].sort((a, b) => {
    const [x, y] = [a.cells[rank].v, b.cells[rank].v];
    return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x - y);
  });
}

function Figure(p: { cell: PageCell }): React.JSX.Element {
  const { text, none, v } = p.cell;
  return none === undefined ? (
    <span className={v === 0 ? INK : undefined}>{text}</span>
  ) : (
    <span className={INK}>
      <span aria-hidden>{text}</span>
      <span className="sr-only">{none}</span>
    </span>
  );
}

function Cards(p: { cards: readonly PageCard[]; rank: PageRank; press: (rank: PageRank) => void; words: PagesWords }): React.JSX.Element {
  return (
    <ul className={PAGES_CARDS} data-testid="pages-cards">
      {p.cards.map((card) => {
        const Icon = ICON[card.key];
        const on = p.rank === card.key;
        return (
          <li key={card.key} className={`card card-border relative min-w-0 bg-base-100 ${on ? "border-primary ring-1 ring-primary" : "hover:border-primary"}`}>
            <div className="card-body min-w-0 flex-row justify-between gap-2 p-3 lg:p-4">
              {/* The button's box is the card's; the chart stands outside it, so its weeks are not the button's name. */}
              <button type="button" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-start after:absolute after:inset-0" aria-pressed={on} onClick={() => p.press(card.key)} data-testid={`pages-card-${card.key}`}>
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                  <Icon className="size-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
                  {card.name}
                </span>
                <span className="text-2xl leading-snug font-semibold tabular-nums">
                  {card.figure ?? <Figure cell={{ v: null, text: p.words["unmeasured.dash"], none: p.words["overview.tile.due.sr"] }} />}
                  {card.of === null ? null : <span className="sm:hidden"> {card.of}</span>}
                </span>
                <span className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs ${INK} ${card.figure === null ? "" : "max-sm:hidden"}`}>
                  {card.line}
                  {card.change === null ? null : card.change.up ? <span className="badge badge-soft badge-sm badge-success">{card.change.text}</span> : <span>{card.change.text}</span>}
                </span>
              </button>
              {card.weeks === null ? null : (
                <div className="hidden h-12 w-16 shrink-0 self-end sm:block lg:hidden xl:block 2xl:w-24">
                  <GrowthLine weeks={card.weeks} label={fill(p.words["overview.tile.trend.label"], { name: card.name, weeks: card.weeks.length })} bare />
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Row(p: { row: PageRowView; rank: PageRank; most: number; open: boolean; press: () => void; words: PagesWords }): React.JSX.Element {
  const { row, rank, open } = p;
  const id = `page-${row.id}`;
  return (
    <>
      <tr data-testid="live-page">
        <th scope="row" className="p-0 font-normal">
          <button type="button" className="flex min-h-11 w-full min-w-0 cursor-pointer items-start gap-2 px-4 py-2 text-start" aria-expanded={open} aria-controls={open ? id : undefined} onClick={p.press}>
            <ChevronDown className={`mt-0.5 size-4 shrink-0 transition-transform duration-250 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} strokeWidth={1.75} aria-hidden />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className={`font-semibold wrap-anywhere ${open ? "" : "line-clamp-2 xl:line-clamp-1"}`} title={row.title}>
                {row.title}
              </span>
              <State row={row} words={p.words} />
            </span>
          </button>
        </th>
        {PAGE_COLUMNS.map((column) => {
          const on = rank === column;
          const { v } = row.cells[column];
          return (
            <td key={column} className={`px-2 text-end whitespace-nowrap tabular-nums last:pe-4 ${GROUP.has(column) ? "border-s border-s-base-300" : ""} ${on ? "bg-primary/5 font-semibold" : ""}`}>
              <Figure cell={row.cells[column]} />
              {column !== "impressions" || row.change === null ? null : (
                <span className={`block text-xs ${row.change.up ? "text-success" : INK}`}>
                  <span aria-hidden>{row.change.text}</span>
                  <span className="sr-only">{row.change.said}</span>
                </span>
              )}
              {on && v !== null && v > 0 && COUNTED.has(column) ? <progress className="progress progress-primary mt-1 block h-1 w-full" value={v} max={p.most} aria-hidden /> : null}
            </td>
          );
        })}
      </tr>
      {open ? (
        <tr id={id}>
          <td colSpan={PAGE_COLUMNS.length + 1} className="bg-base-200 p-0">
            <PageOpened row={row} words={p.words} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** The columns a bar compares: counts, never a place, a yes or a date. */
const COUNTED: ReadonlySet<PageColumn> = new Set(["impressions", "clicks", "visits"]);

function State(p: { row: PageRowView; words: PagesWords }): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {p.row.label === null ? null : <LabelBadge label={p.row.label} className="badge-sm" words={p.words} />}
      <span className={INK}>{p.row.state}</span>
    </span>
  );
}

/** A phone's row: the ranked figure beside the page, and every figure once it is opened. */
function PhoneRow(p: { row: PageRowView; rank: PageRank; open: boolean; press: () => void; words: PagesWords }): React.JSX.Element {
  const { row, open } = p;
  const column = p.rank === "impact" ? "impressions" : p.rank;
  const id = `page-phone-${row.id}`;
  return (
    <li className="min-w-0 border-b border-base-300 last:border-b-0" data-testid="live-page-card">
      <button type="button" className="flex min-h-11 w-full min-w-0 cursor-pointer items-start justify-between gap-3 p-4 text-start" aria-expanded={open} aria-controls={open ? id : undefined} onClick={p.press}>
        <span className="flex min-w-0 flex-col gap-1">
          <span className={`font-semibold wrap-anywhere ${open ? "" : "line-clamp-2"}`}>{row.title}</span>
          <State row={row} words={p.words} />
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-lg font-semibold text-primary tabular-nums">
            <Figure cell={row.cells[column]} />
          </span>
          <span className={`text-xs ${INK}`}>{p.words[RANK_KEY[column]]}</span>
        </span>
      </button>
      {open ? (
        <div id={id} className="bg-base-200">
          <dl className="grid min-w-0 grid-cols-3 gap-3 p-4 pb-0 text-sm">
            {PAGE_COLUMNS.map((c) => (
              <div key={c} className="min-w-0">
                <dt className={`text-xs ${INK}`}>{p.words[COLUMN_KEY[c]]}</dt>
                <dd className="font-semibold">
                  <Figure cell={row.cells[c]} />
                </dd>
              </div>
            ))}
          </dl>
          <PageOpened row={row} words={p.words} />
        </div>
      ) : null}
    </li>
  );
}

export function PagesTable(p: { view: Omit<PagesView, "live" | "google">; rank: PageRank; words: PagesWords; children: React.ReactNode }): React.JSX.Element {
  const { view, words } = p;
  const [asked, set] = useQueryStates(PAGE_RANK);
  // The demo's static copy was drawn without the query, so the address is read only once the page is live in the browser.
  const live = useSyncExternalStore(never, () => true, () => false);
  const rank = live ? rankOf(asked) : p.rank;
  const [reversed, setReversed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const rankBy = (next: PageRank, reverse = false): void => {
    setReversed(reverse);
    void set({ rank: next === "impact" ? null : next, from: null });
  };
  const toggle = (id: string) => (): void => setOpen((now) => (now === id ? null : id));

  const typed = find.trim().toLowerCase();
  const shown = ranked(view.rows.filter((row) => PICKS[filter](row) && row.title.toLowerCase().includes(typed)), rank, reversed);
  const most = rank === "impact" ? 0 : Math.max(1, ...view.rows.map((row) => row.cells[rank].v ?? 0));
  const none = shown.length === 0 ? <p className={`px-4 py-7 ${INK}`} data-testid="pages-no-match">{words["pages.none.match"]}</p> : null;
  const competitors = (className: string): React.JSX.Element => (
    <IntentLink className={className} href="/app/rivals" data-testid="pages-competitors">
      {words["pages.competitors"]}
      <ArrowRight className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
    </IntentLink>
  );

  return (
    <>
      <Cards cards={view.cards} rank={rank} press={(next) => rankBy(next)} words={words} />
      {p.children}
      <label className="select min-h-11 w-full md:hidden">
        <span className="label">{words["pages.rank.label"]}</span>
        <select value={rank} onChange={(e) => rankBy(e.target.value as PageRank)} data-testid="pages-rank">
          {(["impact", ...PAGE_COLUMNS] as const).map((option) => (
            <option key={option} value={option}>
              {words[RANK_KEY[option]].charAt(0).toUpperCase() + words[RANK_KEY[option]].slice(1)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex min-w-0 flex-col gap-3 md:card md:card-border md:gap-0 md:bg-base-100" data-testid="live-pages">
        <div className="flex min-w-0 flex-wrap items-center gap-2 md:p-3">
          <div className="flex min-w-0 flex-wrap gap-2" role="radiogroup" aria-label={words["pages.filter.label"]}>
            {FILTERS.map((id) => {
              const n = view.rows.filter(PICKS[id]).length;
              return id !== "all" && n === 0 ? null : (
                <input key={id} type="radio" name="pages-filter" className={FILTER_PILL} aria-label={fill(words[FILTER_KEY[id]], { n })} checked={filter === id} onChange={() => setFilter(id)} />
              );
            })}
          </div>
          <div className="ms-auto hidden min-w-0 flex-wrap items-center gap-2 md:flex">
            <span className={`text-sm ${INK}`} role="status">
              {fill(words["pages.ranked"], { by: words[RANK_KEY[rank]] })}
            </span>
            {rank === "impact" ? null : (
              <button type="button" className="btn btn-ghost btn-sm min-h-11 text-primary" onClick={() => rankBy("impact")}>
                {words["pages.rank.impact"]}
              </button>
            )}
            <label className="input min-h-11 w-52">
              <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
              <input type="search" placeholder={words["pages.find"]} aria-label={words["pages.find"]} value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="hidden min-w-0 overflow-x-auto border-t border-base-300 md:block lg:max-h-[max(20rem,calc(100dvh-27rem))] lg:overflow-y-auto" tabIndex={0} role="region" aria-label={words["overview.pages.caption"]}>
          <table className="table table-pin-rows xl:table-fixed">
            <caption className="sr-only">{words["overview.pages.caption"]}</caption>
            <thead className={`text-xs ${INK}`}>
              <tr>
                <th scope="col" className="w-[46%] text-base-content/70 xl:w-auto">{words["overview.pages.col.page"]}</th>
                {PAGE_COLUMNS.map((column) => {
                  const on = rank === column;
                  const rising = reversed !== (column === "place");
                  const Arrow = rising ? ArrowUp : ArrowDown;
                  return (
                    <th key={column} scope="col" aria-sort={on ? (rising ? "ascending" : "descending") : undefined} className={`p-0 whitespace-normal ${WIDTH[column]} ${GROUP.has(column) ? "border-s border-s-base-300" : ""} ${on ? "bg-primary/5" : ""}`}>
                      <button type="button" className={`flex min-h-11 w-full cursor-pointer items-center justify-end gap-0.5 ps-1 pe-2 text-end text-xs in-[th:last-child]:pe-4 ${on ? "font-bold text-base-content" : INK}`} onClick={() => rankBy(column, on && !reversed)}>
                        {on ? <Arrow className="size-3 shrink-0" aria-hidden /> : null}
                        <span className={TWO_LINES.has(column) ? "max-w-13" : ""}>{words[COLUMN_KEY[column]]}</span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <Row key={row.id} row={row} rank={rank} most={most} open={open === row.id} press={toggle(row.id)} words={words} />
              ))}
            </tbody>
            <tfoot className="static text-base-content">
              <tr>
                <th scope="row">{fill(words[view.rows.length === 1 ? "pages.total.one" : "pages.total"], { n: view.rows.length })}</th>
                {PAGE_COLUMNS.map((column) => (
                  <td key={column} className={`px-2 text-end tabular-nums ${GROUP.has(column) ? "border-s border-s-base-300" : ""}`}>
                    {view.totals[column]}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
          {none}
        </div>
        <ul className="card card-border min-w-0 bg-base-100 md:hidden" aria-label={words["overview.pages.caption"]}>
          {shown.map((row) => (
            <PhoneRow key={row.id} row={row} rank={rank} open={open === row.id} press={toggle(row.id)} words={words} />
          ))}
          {none === null ? null : <li>{none}</li>}
        </ul>
        <div className="hidden min-w-0 flex-wrap items-center justify-between gap-x-4 border-t border-base-300 px-4 md:flex">
          <p className={`min-w-0 text-xs ${INK}`} data-testid="pages-foot">{view.foot}</p>
          {competitors("inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary")}
        </div>
      </div>
      <p className={`text-xs md:hidden ${INK} ${view.foot === "" ? "hidden" : ""}`}>{view.foot}</p>
      {competitors("card card-border flex min-h-11 flex-row items-center justify-between gap-2 bg-base-100 px-4 py-3 font-semibold text-primary md:hidden")}
    </>
  );
}
