// DESIGN *Pages* — an opened page: its impressions week by week, the searches that showed it, where its visits came
// from, what AI did with it, and its two ways out. Every line was written on the server.
"use client";

import type React from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink, Sparkles } from "lucide-react";
import { fill, type Words } from "@/lib/presentation/copy/fill";
import { GrowthLine } from "@/ui/charts/GrowthLine";
import type { PageRowView } from "./pages-view";
import type { OPENED_KEYS } from "./pages-words";

export type OpenedKey = (typeof OPENED_KEYS)[number];

const INK = "text-base-content/70";

export function PageOpened(p: { row: PageRowView; words: Words<OpenedKey> }): React.JSX.Element {
  const { row, words } = p;
  const most = Math.max(1, ...(row.sources ?? []).map((source) => source.n));
  return (
    <div className="flex min-w-0 flex-col gap-6 p-4 text-sm font-normal whitespace-normal md:ps-10" data-testid="page-opened">
      <div className="grid min-w-0 gap-6 lg:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-semibold">{words["pages.opened.impressions.title"]}</h2>
          {row.weeks === null ? (
            <p className={INK}>{row.googleLine}</p>
          ) : (
            <div className="flex min-w-0 flex-col">
              <div className="h-28">
                <GrowthLine weeks={row.weeks} label={fill(words["overview.tile.trend.label"], { name: words["pages.col.impressions"], weeks: row.weeks.length })} />
              </div>
              <div className={`flex justify-between gap-2 text-xs ${INK}`} aria-hidden>
                <span>{row.weeks[0].name}</span>
                <span>{row.weeks.at(-1)?.name}</span>
              </div>
            </div>
          )}
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-semibold">{words["pages.opened.searches.title"]}</h2>
          {row.searches.length === 0 ? (
            <p className={INK}>{row.noSearches}</p>
          ) : (
            <>
              <p className={`flex justify-end gap-2 text-xs ${INK}`} aria-hidden>
                <span className="w-14 text-end">{words["pages.opened.searches.shown"]}</span>
                <span className="w-10 text-end">{words["pages.opened.searches.place"]}</span>
              </p>
              <ul className="flex min-w-0 flex-col gap-2">
                {row.searches.map((search) => (
                  <li key={search.query} className="flex min-w-0 gap-2">
                    <span className="min-w-0 flex-1 truncate" title={search.query}>{search.query}</span>
                    <span className="w-14 shrink-0 text-end font-semibold tabular-nums">
                      <span className="sr-only">{words["pages.opened.searches.shown"]} </span>
                      {search.shown}
                    </span>
                    <span className="w-10 shrink-0 text-end tabular-nums">
                      <span className="sr-only">{words["pages.opened.searches.place"]} </span>
                      {search.place}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-semibold">{words["pages.opened.visits.title"]}</h2>
          {row.sources === null ? (
            <p className={INK}>{words["pages.visits.early.sr"]}</p>
          ) : (
            <ul className="flex min-w-0 flex-col gap-2">
              {row.sources.map((source) => (
                <li key={source.name} className="flex min-w-0 items-center gap-3">
                  <span className="w-24 shrink-0">{source.name}</span>
                  <progress className="progress progress-primary min-w-0 flex-1" value={source.n} max={most} aria-hidden />
                  <span className="w-10 shrink-0 text-end font-semibold tabular-nums">{source.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
        <section className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="size-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
            {words["pages.opened.answers.title"]}
          </h2>
          {row.answers.map((line) => (
            <p key={line} className="min-w-0 wrap-anywhere">{line}</p>
          ))}
        </section>
        <div className="flex flex-wrap gap-2">
          {row.href === null ? null : (
            <Link className="btn btn-primary min-h-11" href={row.href} prefetch={false}>
              {words["pages.opened.open"]}
              <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
            </Link>
          )}
          {row.url === null ? null : (
            <a className="btn min-h-11 border-base-300 bg-base-100 text-primary" href={row.url} target="_blank" rel="noreferrer">
              {words["pages.opened.live"]}
              <ExternalLink className="size-4" strokeWidth={1.75} aria-hidden />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
