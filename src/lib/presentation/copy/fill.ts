// BUILD §2.5 — the `{name}` substitution, apart from the registry, so a
// client component can fill a sentence its server parent already wrote.

/** A component's sentences, keyed by registry key, as its server parent read them with `wordsOf`. */
export type Words<K extends string> = Readonly<Record<K, string>>;

/** The slot names a sentence holds, in the order they first appear. */
export function slotsOf(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(/\{([A-Za-z0-9_]+)\}/g), (match) => match[1]!))];
}

/** The sentence with every slot filled; a slot not supplied throws naming it, so a half-filled sentence never reaches a screen. */
export function fill(text: string, vars?: Record<string, string | number>): string {
  let filled = text;
  for (const slot of slotsOf(text)) {
    if (!vars || !Object.prototype.hasOwnProperty.call(vars, slot)) {
      throw new Error(`fill(): "${text}" requires slot "${slot}", which was not supplied.`);
    }
    filled = filled.split(`{${slot}}`).join(String(vars[slot]));
  }
  return filled;
}
