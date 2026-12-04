"use client";
// The launch offer's one browser correction: a page built before the last week or the end swaps its arm once on mount.
// It holds no copy key, so the registry stays out of the public bundle.
import type React from "react";
import { useSyncExternalStore } from "react";
import { launchState, type LaunchState } from "@/lib/account/offer/launch";

/** Nothing to subscribe to: the arm is read once, with no timer. */
const still = (): (() => void) => () => undefined;
const keyOf = (state: LaunchState): string => `${state.arm}:${state.days}`;

/** The server's state while hydrating, so the markup matches; then the browser's clock. */
export function useLaunch(served: LaunchState): LaunchState {
  const key = useSyncExternalStore(still, () => keyOf(launchState(new Date())), () => keyOf(served));
  const [arm, days] = key.split(":");
  return { arm: arm as LaunchState["arm"], days: Number(days) };
}

/** Draws `launch` until the end and `after` from it, decided once in the browser. */
export function ByLaunch(p: { served: LaunchState; launch: React.ReactNode; after: React.ReactNode }): React.JSX.Element {
  const state = useLaunch(p.served);
  return <>{state.arm === "after" ? p.after : p.launch}</>;
}
