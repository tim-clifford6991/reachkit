// SPEC §4 *Overview's four tiles* — the foot of a detail's list. Every row is
// drawn (`rowClass`), so it is not shown where every row already fits, and
// pressing it writes `?all=true` so a reload keeps the rest; `shallow` where the client draws the rows.
"use client";

import type React from "react";
import { useQueryStates } from "nuqs";
import { ROWS, SHOW_ALL } from "./frame";
import { useWritable } from "../_shell/writable";

export function ShowAll(p: { total: number; label: string; shallow?: boolean }): React.JSX.Element | null {
  const [{ all }, set] = useQueryStates(SHOW_ALL, { shallow: p.shallow === true });
  // A static demo draws its rows on the server once, so only a press the client draws itself can show more there.
  const drawn = useWritable() || p.shallow === true;
  if (all || p.total <= ROWS.below || !drawn) return null;
  return (
    <button
      type="button"
      className={`btn btn-soft btn-sm min-h-11 w-full sm:w-auto ${p.total <= ROWS.lg ? "lg:hidden" : ""}`}
      onClick={() => void set({ all: true })}
    >
      {p.label}
    </button>
  );
}
