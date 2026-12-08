"use client";
// The launch offer's browser corrections: a page built before the count or the end swaps its arm once on mount,
// and the founder places are read once per page. It holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { armOf, DAYS_SLOT, LEFT_SLOT, launchState, placesSaid, type LaunchState } from "@/lib/account/offer/launch";

/** Nothing to subscribe to: the arm is read once, with no timer. */
const still = (): (() => void) => () => undefined;
const keyOf = (state: LaunchState): string => `${state.arm}:${state.days}`;

/** The server's state while hydrating, so the markup matches; then the browser's clock. */
export function useLaunch(served: LaunchState): LaunchState {
  // Counted to the served sale's end, so a page built in one sale hides its words once that sale is over.
  const key = useSyncExternalStore(still, () => keyOf(launchState(new Date(), served.ends)), () => keyOf(served));
  const [arm, days] = key.split(":");
  return { arm: arm as LaunchState["arm"], days: Number(days), ends: served.ends };
}

/** Draws `launch` until the end and `after` from it, decided once in the browser. */
export function ByLaunch(p: { served: LaunchState; launch: React.ReactNode; after: React.ReactNode }): React.JSX.Element {
  const state = useLaunch(p.served);
  return <>{state.arm === "after" ? p.after : p.launch}</>;
}

/** The arm's own words, with the reader's day count; nothing from the end. */
export function ArmText(p: { served: LaunchState; words: { before: string; count: string; last: string } }): React.JSX.Element | null {
  const launch = useLaunch(p.served);
  const arm = armOf(launch);
  return arm === "after" ? null : <>{p.words[arm].replace(DAYS_SLOT, String(launch.days))}</>;
}

/** One request per page, shared by the offer line and the card; a failed read is `null`, never 0. */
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
