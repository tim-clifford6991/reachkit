"use client";

// The one way a running pass reaches the browser. One reader serves the whole tab, so the side panel, Connect and Overview
// tick the same step at the same moment.
import { useCallback, useState, useSyncExternalStore } from "react";
import { TICK_MS } from "@/app/_poll/paced";
import type { OnboardingStage } from "@/lib/scan/deep/progress";
import type { PassProgress } from "./progress";
import { DRAWN_ROWS, rowBegan, rowsDoneAt } from "./stages";

const POLL_MS = 3_000;
/** A first page an hourly run still has to write can take hours. */
const WAITING_POLL_MS = 60_000;

interface PassShown {
  /** How many of the five steps are ticked. */
  done: number;
  /** When the step under way began, where the pass recorded it. */
  since: string | null;
  /** When the pass itself began, once a poll has said. */
  began: string | null;
  ended: boolean;
}

let shown: PassShown | null = null;
let answer: PassProgress | null = null;
let beat: ReturnType<typeof setTimeout> | undefined;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

/** Draws the next step on the way to the last answer, and comes back while one is left. */
function advance(): void {
  beat = undefined;
  if (shown === null || answer === null) return;
  if (!answer.running && answer.steps !== "finished") {
    // It ended short: no further step is ticked, and the server says how it ended.
    shown = { ...shown, ended: true };
  } else {
    const target = answer.running ? rowsDoneAt(answer.stage) : DRAWN_ROWS.length;
    // Fewer than are ticked is a new pass, drawn where it stands.
    const done = Math.min(shown.done + 1, target);
    shown = answer.running
      ? // ISO instants sort as text, so the first is when the pass began.
        { done, since: rowBegan(done, answer.enteredAt), began: Object.values(answer.enteredAt).sort()[0] ?? null, ended: false }
      : { ...shown, done, since: null, ended: done === target };
    if (done < target) beat = setTimeout(advance, TICK_MS);
  }
  for (const listener of listeners) listener();
}

function start(): () => void {
  const leaving = new AbortController();
  let asking = false;
  let turn: ReturnType<typeof setTimeout> | undefined;
  const ask = async (): Promise<void> => {
    if (document.hidden || asking) return;
    asking = true;
    clearTimeout(turn);
    try {
      const response = await fetch("/api/setup/progress", { signal: leaving.signal });
      if (!response.ok) return;
      const said = (await response.json()) as PassProgress;
      if (leaving.signal.aborted) return;
      answer = said;
      if (beat === undefined) advance();
    } catch {
      // The next turn asks again.
    } finally {
      asking = false;
      // A pass that ended has nothing more to say; coming back to the tab still asks.
      if (!leaving.signal.aborted && answer?.running !== false) turn = setTimeout(() => void ask(), answer?.waiting ? WAITING_POLL_MS : POLL_MS);
    }
  };
  // Asked at once too: a founder can reach this minutes after the page was rendered, or come back to the tab.
  void ask();
  const seen = (): void => void ask();
  document.addEventListener("visibilitychange", seen);
  return () => {
    leaving.abort();
    clearTimeout(turn);
    clearTimeout(beat);
    document.removeEventListener("visibilitychange", seen);
    shown = answer = null;
    beat = undefined;
  };
}

/** Joins the tab's one reader, starting it on `opening`; the last to leave stops it. */
export function watchPass(opening: PassShown, listener: () => void): () => void {
  listeners.add(listener);
  shown ??= opening;
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stop?.();
    stop = null;
  };
}

/** Opens on what the server rendered and keeps up from there, a step at a time; with no step to open on there is no pass, and nothing is asked. */
export function usePassStage(stage: OnboardingStage | null, since: string | null): PassShown {
  const [opening] = useState<PassShown>(() => ({ done: stage === null ? 0 : rowsDoneAt(stage), since, began: null, ended: false }));
  const watching = stage !== null;
  const subscribe = useCallback((listener: () => void) => (watching ? watchPass(opening, listener) : () => undefined), [watching, opening]);
  return useSyncExternalStore(subscribe, () => (watching ? shown : null), () => null) ?? opening;
}
