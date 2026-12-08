"use client";
// The offer's browser clock: one beat on each UTC second, shared by every leaf, so a page built in one phase turns to the
// next at its boundary without a reload; the founder places are read once per page. It holds no copy key, so the registry
// stays out of the public bundle.
import type React from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LEFT_SLOT, launchState, placesSaid, type LaunchState } from "@/lib/account/offer/launch";

const beats = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
const beat = (): void => beats.forEach((listener) => listener());
// Each wait ends just past the next whole second, so the digits never skip one.
const wait = (): void => {
  timer = setTimeout(() => {
    beat();
    wait();
  }, 1005 - (Date.now() % 1000));
};
/** Time left is read from the clock on every beat and on return to the tab, never counted down. */
function onBeat(listener: () => void): () => void {
  beats.add(listener);
  if (beats.size === 1) {
    wait();
    document.addEventListener("visibilitychange", beat);
  }
  return () => {
    beats.delete(listener);
    if (beats.size > 0) return;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", beat);
  };
}

/** The whole UTC second now, or `null` while hydrating, so the built markup matches. */
export function useSecond(): number | null {
  return useSyncExternalStore(onBeat, () => Math.floor(Date.now() / 1000), () => null);
}

/** The server's state while hydrating; then the browser's clock, re-decided only when the arm changes. */
export function useLaunch(served: LaunchState): LaunchState {
  // Counted to the served sale's end, so a page built in one sale hides its words once that sale is over.
  const arm = useSyncExternalStore(onBeat, () => launchState(new Date(), served.ends).arm, () => served.arm);
  return { arm, ends: served.ends };
}

/** Draws `launch` until the end and `after` from it, turning at the end without a reload. */
export function ByLaunch(p: { served: LaunchState; launch: React.ReactNode; after: React.ReactNode }): React.JSX.Element {
  const state = useLaunch(p.served);
  return <>{state.arm === "after" ? p.after : p.launch}</>;
}

/** The units a clock prints after each figure, as written by the server. */
export type ClockUnits = readonly [days: string, hours: string, minutes: string, seconds: string];
/** Seconds in each unit, and how many of it the next unit up holds. */
const UNITS = [
  { span: 86_400, wrap: Infinity },
  { span: 3_600, wrap: 24 },
  { span: 60, wrap: 60 },
  { span: 1, wrap: 60 },
] as const;

/**
 * Time left to `ends` as four fixed-width chips. Dashes until mounted, never a built or zero time; the figures are
 * daisyUI `countdown`, whose roll the reduced-motion rule stops. Hidden from assistive tech: the caller names the end once.
 */
export function Clock(p: { ends: number; second: number | null; units: ClockUnits; chip: string }): React.JSX.Element {
  const left = p.second === null ? null : Math.max(0, Math.floor(p.ends / 1000) - p.second);
  return (
    <span aria-hidden className="inline-flex gap-1">
      {UNITS.map(({ span, wrap }, i) => {
        const value = left === null ? null : Math.floor(left / span) % wrap;
        return (
          <span key={span} className={`rounded-md px-1.5 py-0.5 tabular-nums ${p.chip}`}>
            {/* One line tall and two figures wide in both states, so the figures arriving move nothing. */}
            <span className="inline-flex h-[1lh] w-[2ch] items-center justify-end align-top">
              {value === null ? (
                "--"
              ) : (
                // The figure is drawn by the countdown's own glyphs; a text node here would sit clipped under them.
                <span className="countdown">
                  <span style={{ "--value": value, "--digits": 2 } as React.CSSProperties} />
                </span>
              )}
            </span>
            {p.units[i]}
          </span>
        );
      })}
    </span>
  );
}

/** One request per page, shared by every offer block on it; a failed read is `null`, never 0. */
let asked: Promise<number | null> | null = null;
const askTaken = (): Promise<number | null> =>
  (asked ??= fetch("/offer/spots")
    .then((response) => (response.ok ? (response.json() as Promise<{ taken?: unknown }>) : null))
    .then((body) => (typeof body?.taken === "number" ? body.taken : null))
    .catch(() => null));

/** The places taken: the server's count where it read one, else the page's one browser read; `null` until then. */
export function useTaken(served?: number | null): number | null {
  const [read, setRead] = useState<number | null>(null);
  useEffect(() => {
    if (served !== undefined) return;
    let live = true;
    void askTaken().then((taken) => {
      if (live) setRead(taken);
    });
    return () => {
      live = false;
    };
  }, [served]);
  return served === undefined ? read : served;
}

/** Draws `open` while a founder place is left (or the count is unread), and `gone` once all are taken. */
export function ByPlaces(p: { served?: number | null; open: React.ReactNode; gone: React.ReactNode }): React.JSX.Element {
  return <>{placesSaid(useTaken(p.served)).kind === "gone" ? p.gone : p.open}</>;
}

/** The places in words, in its own `span`: `first` below the count, `left` with the places left; nothing where a state has no words. */
export function PlacesText(p: { served?: number | null; words: { first: string | null; left: string }; className: string }): React.JSX.Element | null {
  const said = placesSaid(useTaken(p.served));
  const text = said.kind === "left" ? p.words.left.replace(LEFT_SLOT, String(said.left)) : said.kind === "first" ? p.words.first : null;
  return text === null ? null : <span className={p.className}>{text}</span>;
}
