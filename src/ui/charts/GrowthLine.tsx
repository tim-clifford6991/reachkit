"use client";
// BUILD §2.4 — the growth line, drawn by Recharts (#550)
//
// Area + line in `--chart-you`, the endpoint dot ringed in `--color-base-100` and
// labelled with its value, no axis and no gridline (#386). Every week keeps
// its column and its tooltip, `name · value`.
//
// Recharts paints after hydration, so the server renders the frame alone.
// The readings are also written as a visually hidden list, which is what a
// screen reader and a server render both get.
import type React from "react";
import { Area, AreaChart, ReferenceDot, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { SERIES_DRAW } from "@/ui/motion";

/** Theme paint and Recharts keys, named: values, never copy. */
const PAINT = { you: "var(--chart-you)", surface: "var(--color-base-100)", goal: "var(--chart-goal)" } as const;
const KEY = { name: "name", value: "value", top: "top", target: "insideTopLeft" } as const;
/** The target line's dash, bound to a name: the copy sweep reads a bare
 *  JSX attribute string as product voice, and it is right to. A length in
 *  SVG user units is paint, not a sentence. */
const TARGET_DASH = "4 4";

const COUNT = new Intl.NumberFormat("en-US");

export interface GrowthWeek {
  readonly name: string;
  readonly value: number;
}

/**
 * A line the series is climbing towards, drawn dashed in `--chart-goal`
 * with its own direct label (DESIGN rule 2: direct labels, no legend).
 *
 * Optional, and the Overview passes none: a week series there is a count
 * with no target, and a dashed line across it would claim a goal the
 * product has not set. The landing's hero passes one, because the band
 * boundary it draws *is* a real threshold (`SCORE_BAND_BOUNDS`).
 *
 * `label` is already a written string when it arrives — this module holds
 * no copy key, only paint.
 */
export interface GrowthTarget {
  readonly value: number;
  readonly label: string;
}

interface Row extends GrowthWeek {
  readonly tip: string;
}

export function GrowthLine(
  p: {
    label: string;
    weeks: readonly [GrowthWeek, ...GrowthWeek[]];
    /** Drawn where present; nothing is drawn where it is absent. */
    target?: GrowthTarget;
  }
): React.JSX.Element {
  const rows = p.weeks.map((week): Row => ({ ...week, tip: `${week.name} · ${COUNT.format(week.value)}` }));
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
        margin={{ top: 20, right: 24, bottom: 4, left: 4 }}
        style={{ width: "100%", height: "100%" }}
      >
        <XAxis dataKey={KEY.name} hide />
        {/* The target is part of the frame, not an overlay: a reference
            line above the domain's top would be clipped away, and a goal
            the chart cannot draw is worse than no goal. */}
        <YAxis hide domain={[0, (max: number) => Math.max(max, p.target?.value ?? 0, 1)]} />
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
        {p.target ? (
          <ReferenceLine
            y={p.target.value}
            stroke={PAINT.goal}
            strokeWidth={1.5}
            strokeDasharray={TARGET_DASH}
            // At the **left** end of the dashed line: the right end is
            // where the series ends, and its own value label sits there.
            label={{ value: p.target.label, position: KEY.target, fill: PAINT.goal, className: "num", fontSize: 12 }}
          />
        ) : null}
        {last ? (
          <ReferenceDot
            x={last.name}
            y={last.value}
            r={3}
            fill={PAINT.you}
            stroke={PAINT.surface}
            strokeWidth={2}
            label={{ value: COUNT.format(last.value), position: KEY.top, fill: PAINT.you, className: "num", fontSize: 12 }}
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
