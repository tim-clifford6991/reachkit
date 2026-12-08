// SPEC §2 — the searches where buyers don't find the site, one row each with its own monthly figure and never a total. Row 1 is the free
// page; every other row is one we write, a badge that opens nothing.
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { Num } from "../_address/measured";
import { FIRST_PAGE_ANCHOR } from "../_problems/cards";
import type { MissingPage } from "../_problems/model";

/** "1 Free · 8 We Write": the free part only where a page is free, the rest only where there is one. */
function tallyOf(count: number, free: boolean): string {
  const rest = free ? count - 1 : count;
  return [...(free ? [copy("report.list.free")] : []), ...(rest > 0 ? [copy("report.list.write", { count: String(rest) })] : [])].join(" · ");
}

function Row(p: { page: MissingPage; n: number; free: boolean; here?: string }): React.JSX.Element {
  return (
    <li className={`border-base-300 flex min-w-0 items-center gap-3 border-t px-4 py-2 ${p.free ? "bg-(--ok-bg)" : ""}`}>
      <span className="num text-base-content/70 w-5 shrink-0 text-xs">{p.n}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold" title={p.page.search}>
          {p.page.search}
        </span>
        {p.page.volume === null ? null : (
          <span className="text-base-content/70 text-xs">
            <Num>{copy("report.missing.volume", { volume: p.page.volume.toLocaleString("en-US") })}</Num>
          </span>
        )}
      </span>
      {p.free && p.here !== undefined ? (
        <span className="text-success shrink-0 text-sm font-semibold">{p.here}</span>
      ) : p.free ? (
        <a href={`#${FIRST_PAGE_ANCHOR}`} className="link link-success shrink-0 text-sm font-semibold">
          {copy("report.list.read")}
        </a>
      ) : (
        <span className="badge badge-soft badge-primary shrink-0 font-semibold">{copy("report.list.we-write")}</span>
      )}
    </li>
  );
}

/** Every search the report found the site missing from, the free one first; nothing is drawn where there are none. */
export function MissingPagesList(p: {
  pages: readonly MissingPage[];
  freeSearch: string | null;
  /** Row 1's words where the free page is the one on screen, so it links nowhere. */
  here?: string;
}): React.JSX.Element | null {
  if (p.pages.length === 0) return null;
  const free = p.freeSearch === null ? -1 : p.pages.findIndex((page) => page.search === p.freeSearch);
  const pages = free <= 0 ? p.pages : [p.pages[free]!, ...p.pages.slice(0, free), ...p.pages.slice(free + 1)];
  const count = pages.length;
  return (
    <section aria-labelledby="missing-h" className="card card-border bg-base-100 overflow-hidden" data-testid="report-missing-pages">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-3">
        <h2 id="missing-h" className="text-xl font-bold">
          {count === 1 ? copy("report.list.title.one") : copy("report.list.title", { count: String(count) })}
        </h2>
        <p className="text-primary text-sm font-semibold">{tallyOf(count, free !== -1)}</p>
      </div>
      <ol role="list" className="list-none">
        {pages.map((page, i) => (
          <Row key={`${i}-${page.search}`} page={page} n={i + 1} free={free !== -1 && i === 0} here={p.here} />
        ))}
      </ol>
    </section>
  );
}
