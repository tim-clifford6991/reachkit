// BUILD §2.5 — one sentence, resolved from its key.
//
// One property read plus named-slot substitution, no interpolation engine:
// a slot is the literal text `{name}` inside the sentence. A slot the caller
// does not supply throws naming it, so a half-substituted sentence never
// reaches a screen. No network, no clock, no reader parameter.
import { COPY, type CopyKey } from "./registry.ts";
import { fill } from "./fill.ts";

/** The sentence with its slots still in it, for a client component to `fill()` with what only the browser knows. */
export function sentence(key: CopyKey): string {
  if (COPY[key] === "") {
    throw new Error(`copy(): "${key}" is owner-owed — no sentence has been written for it yet.`);
  }
  return COPY[key];
}

export function copy(key: CopyKey, vars?: Record<string, string | number>): string {
  return fill(sentence(key), vars);
}
