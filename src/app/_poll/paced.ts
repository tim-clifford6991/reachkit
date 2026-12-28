// A list of steps is ticked one at a time, in order, however many finished between two reads.
"use client";

import { useEffect, useState } from "react";

/** How long each step stands before the next is ticked. */
export const TICK_MS = 700;

export type StepAt = "done" | "now" | "next";

/** How each step stands with `ticked` of the done ones ticked: the first left is still under way, and what comes after it waits. */
export function stepsAt(steps: readonly StepAt[], ticked: number): readonly StepAt[] {
  let before = 0;
  return steps.map((at) => {
    const turn = at === "done" ? before++ : before;
    return turn > ticked ? "next" : at === "done" && turn === ticked ? "now" : at;
  });
}

/** `done`, reached one step at a time from what was first drawn. */
export function usePaced(done: number): number {
  const [shown, setShown] = useState(done);
  useEffect(() => {
    if (shown >= done) return;
    const timer = setTimeout(() => setShown(shown + 1), TICK_MS);
    return () => clearTimeout(timer);
  }, [shown, done]);
  return Math.min(shown, done);
}
