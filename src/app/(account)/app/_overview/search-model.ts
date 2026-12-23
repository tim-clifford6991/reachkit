// SPEC §4 — the words two screens key a search by, and what Plan's week holds for one.

/** A page on a day of Plan's week, by the search it targets. `day` is the day as the cell names it ("Tue 20"). */
export interface Planned {
  day: string;
  today: boolean;
}

/** The key two readers of one search agree on. */
export function searchKey(search: string): string {
  return search.trim().toLowerCase().replace(/\s+/g, " ");
}
