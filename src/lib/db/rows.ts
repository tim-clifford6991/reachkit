// A read that can outgrow one request, read whole: PostgREST answers at most `ROWS` rows and drops the rest without an error.
const ROWS = 1000;
const TRIES = 3;
// Encoded characters of ids a request's address carries: an address over 16 KB is refused whole.
const ID_CHARS = 8000;

type Read<T, E> = { data: T[]; error: null } | { data: null; error: E | Error };
type Paged<T, E> = { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: E | null }> };

/** Every row of `query`, or its first error, in the shape one request answers. `query` builds the read afresh for each page
 *  and orders it by a unique key. Each page opens on the row the last one ended on: where it does not, a row joined or left
 *  the list between the two, one would be skipped or read twice, and the list is read again from its start.
 *  With `ids`, `query` filters on the part it is given: the parts are read side by side, each row comes back once, and
 *  the order holds within a part only. */
export async function everyRow<T, E>(query: (part: readonly string[]) => Paged<T, E>, ids?: readonly string[]): Promise<Read<T, E>> {
  if (ids === undefined) return everyPage(() => query([]));
  const reads = await Promise.all(partsOf(ids).map((part) => everyPage(() => query(part))));
  return reads.find((read) => read.error !== null) ?? { data: reads.flatMap((read) => read.data ?? []), error: null };
}

function partsOf(ids: readonly string[]): string[][] {
  const parts: string[][] = [];
  let room = 0;
  for (const id of new Set(ids)) {
    // Its comma, and the quotes a value with a reserved character is sent in.
    const chars = encodeURIComponent(id).length + 9;
    if (parts.length === 0 || chars > room) {
      parts.push([]);
      room = ID_CHARS;
    }
    parts.at(-1)!.push(id);
    room -= chars;
  }
  return parts;
}

async function everyPage<T, E>(query: () => Paged<T, E>): Promise<Read<T, E>> {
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

/** Postgres's code for a row that is already there. */
export const UNIQUE_VIOLATION = "23505";

/** A read's rows, or a throw that names what could not be read. */
export function rowsOf<T>(result: { data: T[] | null; error: { message: string } | null }, what: string): T[] {
  if (result.error !== null) throw new Error(`could not read ${what}: ${result.error.message}`);
  return result.data ?? [];
}
