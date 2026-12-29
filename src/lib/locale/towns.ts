// src/lib/locale/towns.ts — SPEC §6: the towns a founder picks from while typing, off the search vendor's free list as we keep it.
import { unstable_cache } from "next/cache";
import { REGION_CODES } from "@/lib/vendors/dataforseo/locations";
import { COUNTRIES, type Country, type Place } from "./locales";
import { folded, placeOf } from "./place";

/** How many towns are listed at once, and the letters it takes. */
const LISTED = 8;
const LETTERS = 2;
/** The vendor's list changes a few times a year. */
const KEPT_S = 30 * 86_400;

interface Town {
  /** As it is picked: "Springfield, Missouri". No two of a country read alike. */
  label: string;
  place: Place & { location: string };
  /** What typed letters are compared with: the label, and the list's own name. */
  keys: readonly string[];
}

/** The towns of one country, best kind first; the same town listed twice is one. */
export function townsFrom(country: Country, names: readonly (readonly [string, string?])[]): Town[] {
  const towns = new Map<string, Town>();
  for (const [listed, own] of names) {
    const [head = "", ...within] = listed.split(",").map((part) => part.trim());
    const name = own ?? head;
    // "Manchester,Manchester,England" is Manchester in England.
    const regions = [...new Set(within)].filter((part) => part !== head && part !== name);
    const label = [name, ...regions].join(", ");
    const place = placeOf(name.replace(/\s*\(.*\)/, ""), regions[0]);
    if (place === null || towns.has(folded(label))) continue;
    towns.set(folded(label), { label, place: { ...place, location: `${listed},${COUNTRIES[country].location}` }, keys: label === [head, ...within].join(", ") ? [folded(label)] : [folded(label), folded(listed)] });
  }
  return [...towns.values()];
}

/** What was typed, folded, and the same with a closing state code written out: "austin tx" is "austin texas". */
function asked(typed: string): string[] {
  const said = folded(typed);
  const [, town, code] = /^(.+) (\S+)$/.exec(said) ?? [];
  const region = code === undefined ? undefined : REGION_CODES[code];
  return region === undefined ? [said] : [said, `${town} ${region}`];
}

/** The towns whose name begins with what was typed, the one with the fewest letters left first. */
export function townsLike(towns: readonly Town[], typed: string): string[] {
  const said = asked(typed);
  if (said[0]!.length < LETTERS) return [];
  return towns
    .filter((town) => town.keys.some((key) => said.some((each) => key.startsWith(each))))
    .sort((a, b) => a.place.name.length - b.place.name.length || a.label.split(",").length - b.label.split(",").length || a.label.localeCompare(b.label))
    .slice(0, LISTED)
    .map((town) => town.label);
}

/** The stored list, read from the vendor once in thirty days; a failed read throws, so it is not kept. */
const stored = unstable_cache(
  async (country: Country) => {
    const { placeNames } = await import("@/lib/vendors/dataforseo");
    const names = await placeNames(country);
    if (names === null) throw new Error(`towns: the list of ${country} could not be read`);
    return names;
  },
  ["towns"],
  { revalidate: KEPT_S }
);

const READ = new Map<Country, Promise<Town[]>>();

/** One country's towns, prepared once an instance; `null` where the list cannot be read. Never throws. */
async function townsOf(country: Country): Promise<Town[] | null> {
  const held = READ.get(country) ?? stored(country).then((names) => townsFrom(country, names));
  READ.set(country, held);
  return held.catch((error: unknown) => {
    READ.delete(country);
    console.warn(JSON.stringify({ event: "towns_unread", country, detail: String(error) }));
    return null;
  });
}

export async function searchTowns(country: Country, typed: string): Promise<string[] | null> {
  const towns = await townsOf(country);
  return towns === null ? null : townsLike(towns, typed);
}

/** How long a save waits for a list not kept yet. */
const SAVE_WAITS_MS = 3_000;

/** The listed town an answer names in full, as picked or typed out, under the spelling given; `null` for any other, which the next pass looks up. */
export async function townNamed(country: Country, answer: string): Promise<Town["place"] | null> {
  const said = asked(answer);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(resolve, SAVE_WAITS_MS, null)));
  const towns = await Promise.race([townsOf(country), late]).finally(() => clearTimeout(timer));
  const place = towns?.find((town) => town.keys.some((key) => said.includes(key)))?.place;
  if (place === undefined) return null;
  const given = placeOf(answer)?.name ?? "";
  return folded(given) === folded(place.name) && given !== given.toLowerCase() ? { ...place, name: given } : place;
}
