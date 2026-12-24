// A read that can outgrow one request, read whole: PostgREST answers at most `ROWS` rows and drops the rest without an error.
const ROWS = 1000;
const TRIES = 3;

/** Every row of `query`, or its first error, in the shape one request answers. `query` builds the read afresh for each page
 *  and orders it by a unique key. Each page opens on the row the last one ended on: where it does not, a row joined or left
 *  the list between the two, one would be skipped or read twice, and the list is read again from its start. */
export async function everyRow<T, E>(query: () => { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: E | null }> }): Promise<{ data: T[]; error: null } | { data: null; error: E | Error }> {
  for (let tries = 0; tries < TRIES; tries++) {
    const rows: T[] = [];
    for (;;) {
      const seen = rows.length === 0 ? 0 : 1;
      const from = rows.length - seen;
      const { data, error } = await query().range(from, from + ROWS - 1);
      if (error !== null) return { data: null, error };
      const page = data ?? [];
      if (seen === 1 && JSON.stringify(page[0]) !== JSON.stringify(rows.at(-1))) break;
      rows.push(...page.slice(seen));
      if (page.length < ROWS) return { data: rows, error: null };
    }
  }
  return { data: null, error: new Error("the list changed each time it was read") };
}
