"use client";
// BUILD §2.4 — the growth line, drawn by Recharts (#550)
//
// Area + line in `--chart-you`, the endpoint dot ringed in `--color-base-100` and
// labelled with its value, no axis and no gridline (#386). Every week keeps
// its column and its tooltip: `name · value`, or `name · unread` for a week
// with no reading, which is drawn at its value but takes no endpoint dot.
//
// Recharts paints after hydration, so the server renders the frame alone.
// The readings are also written as a visually hidden list, which is what a
// screen reader and a server render both get.
import type React from "react";
import { Area, AreaChart, ReferenceDot, Tooltip, XAxis, YAxis } from "recharts";
import { SERIES_DRAW } from "@/ui/motion";

/** Theme paint and Recharts keys, named: values, never copy. */
const PAINT = { you: "var(--chart-you)", surface: "var(--color-base-100)" } as const;
const KEY = { name: "name", value: "value", top: "top" } as const;
const COUNT = new Intl.NumberFormat("en-US");

export interface GrowthWeek {
  readonly name: string;
  readonly value: number;
  /** Said in place of the value where the week was not read. */
  readonly unread?: string;
}

interface Row extends GrowthWeek {
  readonly tip: string;
}

export function GrowthLine(
  p: {
    label: string;
    weeks: readonly [GrowthWeek, ...GrowthWeek[]];
    /** Beside the figure it draws: the end dot carries no value of its own. */
    bare?: boolean;
  }
): React.JSX.Element {
  const rows = p.weeks.map((week): Row => ({ ...week, tip: `${week.name} · ${week.unread ?? COUNT.format(week.value)}` }));
  const last = p.weeks.at(-1);

  return (
    <figure
      aria-label={p.label}
      className="m-0 h-full w-full"
    >
      <AreaChart
        responsive
        // The chart sits inside a link, which may hold no tab stop of its own; the list below is what a reader gets.
        accessibilityLayer={false}
        data={rows}
        margin={p.bare ? { top: 6, right: 6, bottom: 6, left: 6 } : { top: 20, right: 24, bottom: 4, left: 4 }}
        style={{ width: "100%", height: "100%" }}
      >
        <XAxis dataKey={KEY.name} hide />
        <YAxis hide domain={[0, (max: number) => Math.max(max, 1)]} />
        <Tooltip
          cursor={false}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as Row | undefined;
            return active && row ? (
              <p className="num rounded-field bg-base-content px-2 py-1 text-xs text-base-100">{row.tip}</p>
            ) : null;
          }}
        />
        <Area
          dataKey={KEY.value}
          {...SERIES_DRAW}
          stroke={PAINT.you}
          strokeWidth={2.25}
          fill={PAINT.you}
          fillOpacity={0.1}
          dot={false}
          activeDot={false}
        />
        {last !== undefined && last.unread === undefined ? (
          <ReferenceDot
            x={last.name}
            y={last.value}
            r={3}
            fill={PAINT.you}
            stroke={PAINT.surface}
            strokeWidth={2}
            label={p.bare ? undefined : { value: COUNT.format(last.value), position: KEY.top, fill: PAINT.you, className: "num", fontSize: 12 }}
          />
        ) : null}
      </AreaChart>
      <ul className="sr-only">
        {rows.map((row) => (
          <li key={row.name}>{row.tip}</li>
        ))}
      </ul>
    </figure>
  );
}
