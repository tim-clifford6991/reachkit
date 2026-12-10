// SPEC §4 (plate O4) — On Google's three pills and the rows they pick. The choice is `?show=`, read on the
// first render, then switched in the browser: the server already sent every row.
"use client";

import type React from "react";
import { useQueryStates } from "nuqs";
import { FILTER_PILL, GOOGLE_SHOWN, rowClass, SHOW_ALL, SHOW_GOOGLE } from "./frame";
import { PhoneRow } from "./PhoneRow";
import { ShowAll } from "./ShowAll";

type ByShown = Readonly<Record<(typeof GOOGLE_SHOWN)[number], string>>;

export function GoogleFilter(p: { label: string; labels: ByShown }): React.JSX.Element {
  const [{ show }, set] = useQueryStates(SHOW_GOOGLE, { shallow: true });
  return (
    <div className="flex min-w-0 flex-wrap gap-2" role="radiogroup" aria-label={p.label} data-testid="google-filter">
      {(["all", "showing", "not-yet"] as const).map((id) => (
        <input
          key={id}
          type="radio"
          name="google-show"
          className={FILTER_PILL}
          aria-label={p.labels[id]}
          checked={show === id}
          onChange={() => void set({ show: id })}
        />
      ))}
    </div>
  );
}

/** One live page, drawn on the server: its table cells and its phone line. `on` is whether the tile counts it. */
export interface GoogleRow {
  id: string;
  on: boolean;
  href: string | null;
  cells: React.ReactNode;
  card: React.ReactNode;
}

export function GoogleRows(p: { rows: readonly GoogleRow[]; head: React.ReactNode; list: string; empty: ByShown; more: ByShown; children: React.ReactNode }): React.JSX.Element {
  const [{ show, all }] = useQueryStates({ ...SHOW_GOOGLE, ...SHOW_ALL });
  const rows = show === "all" ? p.rows : p.rows.filter((r) => r.on === (show === "showing"));
  return (
    <>
      {rows.length === 0 ? (
        <p className="p-4 text-base-content/70" data-testid="google-pages-empty">
          {p.empty[show]}
        </p>
      ) : (
        <>
          <div className="hidden min-w-0 overflow-x-auto md:block">
            <table className="table">
              {p.head}
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} className={rowClass(i, all, true)} data-testid="google-page">
                    {r.cells}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="list min-w-0 md:hidden" aria-label={p.list}>
            {rows.map((r, i) => (
              <PhoneRow key={r.id} href={r.href} className={rowClass(i, all)} testId="google-page-card">
                {r.card}
              </PhoneRow>
            ))}
          </ul>
        </>
      )}
      <div className="flex min-w-0 flex-col items-center gap-2 p-3 text-center">
        <ShowAll total={rows.length} label={p.more[show]} shallow />
        {p.children}
      </div>
    </>
  );
}
