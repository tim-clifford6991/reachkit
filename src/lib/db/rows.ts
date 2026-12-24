// A read that can outgrow one request, read whole: PostgREST answers at most `ROWS` rows and drops the rest without an error.
const ROWS = 1000;

/** Every row of `query`, or its first error, in the shape one request answers. `query` builds the read afresh for each page
 *  and orders it by a unique key, without which a row can fall between two pages. */
export async function everyRow<T, E>(query: () => { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: E | null }> }): Promise<{ data: T[]; error: null } | { data: null; error: E }> {
  const rows: T[] = [];
  for (let from = 0; ; from += ROWS) {
    const { data, error } = await query().range(from, from + ROWS - 1);
    if (error !== null) return { data: null, error };
    rows.push(...(data ?? []));
    if ((data ?? []).length < ROWS) return { data: rows, error: null };
  }
}
