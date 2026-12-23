// SPEC §4 (plates O4, O8) — On Google's detail below its head: one row per live page, with its own search,
// that search's demand, its place (and, where it went up, that it is climbing) and the best competitor there. A table from
// `md`, one line per page on a phone. Visits from Google are not stored, so they are not drawn.
import type React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { copy } from "@/lib/presentation/copy";
import { formatCount } from "../_shell/format";
import type { GoogleSearchRow } from "./google-pages";
import { googleWords } from "./place-words";
import type { GOOGLE_SHOWN } from "./frame";
import { GoogleRows } from "./GoogleFilter";

const INK = "text-base-content/70";

export function Dash(p: { sr: string }): React.JSX.Element {
  return (
    <span>
      <span aria-hidden>{copy("unmeasured.dash")}</span>
      <span className="sr-only">{p.sr}</span>
    </span>
  );
}

function Search(p: { row: GoogleSearchRow; plain?: boolean }): React.JSX.Element {
  const text = p.row.search ?? p.row.page.title;
  const { href } = p.row.page;
  return href === null || p.plain === true ? (
    <span className="font-mono text-sm break-words">{text}</span>
  ) : (
    <Link className="link link-hover font-mono text-sm break-words" href={href} prefetch={false}>
      {text}
    </Link>
  );
}

function placeLine({ page }: GoogleSearchRow, next: string): string {
  const place = googleWords(page.reading, page.state, page.line.kind === "flat" ? page.line.weeks : 0, page.takesTurns ? null : next);
  // The label looks back to the page's best place, the words one reading: together they are said only where both rise.
  const { place: now = null, prev = null } = page.reading ?? {};
  const up = page.label === "climbing" && now !== null && prev !== null && prev > now.value;
  return up ? `${place} · ${copy("overview.search.doing.climbing")}` : place;
}

export function GoogleTable(p: {
  /** The pages the tile counts, then the rest: every row, so the pills switch in the browser. */
  on: readonly GoogleSearchRow[];
  notYet: readonly GoogleSearchRow[];
  /** The next check's day, for a page not checked yet. */
  next: string;
  /** Each pill's line where it picks no row. */
  empty: Readonly<Record<(typeof GOOGLE_SHOWN)[number], string>>;
  /** "Checked {date}", where a pass read the places. */
  checked: string | null;
}): React.JSX.Element {
  const rows = [...p.on.map((row) => ({ row, on: true })), ...p.notYet.map((row) => ({ row, on: false }))];
  const more = (n: number): string => copy("overview.detail.show-all.pages", { n: formatCount(n) });
  return (
    <section className="card card-border min-w-0 bg-base-100" data-testid="google-pages">
      <Suspense fallback={null}>
        <GoogleRows
          rows={rows.map(({ row, on }) => ({
            id: row.page.id,
            on,
            href: row.page.href,
            cells: (
              <>
                <td>
                  <Search row={row} />
                </td>
                <td className="whitespace-nowrap">{row.volume === null ? <Dash sr={copy("overview.google.unmeasured.sr")} /> : formatCount(row.volume)}</td>
                <td>{placeLine(row, p.next)}</td>
                <td className="break-words">
                  {row.rival === null ? <Dash sr={copy("overview.google.unread.sr")} /> : copy("overview.google.rival", { name: row.rival.name, n: formatCount(row.rival.place) })}
                </td>
              </>
            ),
            card: (
              <>
                <Search row={row} plain />
                <span className="font-semibold">{placeLine(row, p.next)}</span>
              </>
            ),
          }))}
          head={
            <>
              <caption className="sr-only">{copy("overview.google.title")}</caption>
              <thead className={INK}>
                <tr>
                  <th scope="col" className="w-[30%]">{copy("overview.google.col.search")}</th>
                  <th scope="col">{copy("overview.google.col.volume")}</th>
                  <th scope="col">{copy("overview.google.col.place")}</th>
                  <th scope="col">{copy("overview.google.col.rival")}</th>
                </tr>
              </thead>
            </>
          }
          list={copy("overview.google.title")}
          empty={p.empty}
          more={{ all: more(rows.length), showing: more(p.on.length), "not-yet": more(p.notYet.length) }}
        >
          <p className={`text-xs ${INK}`}>{copy("overview.google.caption")}</p>
          {p.checked === null ? null : <p className={`text-xs ${INK}`} data-testid="search-measured">{p.checked}</p>}
        </GoogleRows>
      </Suspense>
    </section>
  );
}
