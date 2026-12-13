// The live demo's per-render flag, in a leaf module so a store can ask it without reaching the session.
import { cache } from "react";

// Per render, never module state, so one visitor's demo cannot reach another request.
const demoRender = cache((): { on: boolean } => ({ on: false }));

/** Draws this render as the demo account. Writes never consult it. */
export function enterDemo(): void {
  demoRender().on = true;
}

/** Whether this render draws the demo account. */
export function inDemo(): boolean {
  return demoRender().on;
}

/** A failed read's stand-in; the demo rethrows instead, because its copy is cached for the hour. */
export function spare<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    if (inDemo()) throw error;
    return fallback;
  };
}
