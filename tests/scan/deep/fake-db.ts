// tests/scan/deep/fake-db.ts — a small in-memory stand-in for the two
// PostgREST calls this issue's modules make.
//
// It is deliberately not a mock of `dbAdmin()` shaped by what the code
// happens to call: it holds rows, applies the filters it is given and
// answers with what matched, so a query that filters wrongly fails here
// the way it would fail against Postgres. `update` returns the rows it
// actually changed, which is what makes the release latch's "zero rows
// means somebody else won" testable at all.
export type Row = Record<string, unknown>;

export interface FakeDb {
  tables: Record<string, Row[]>;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: null }>;
  rpcCalls: { fn: string; args: Record<string, unknown> }[];
  client: { from: (table: string) => unknown; rpc: FakeDb["rpc"] };
}

type Filter = (row: Row) => boolean;

export function fakeDb(tables: Record<string, Row[]> = {}): FakeDb {
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];

  const db: FakeDb = {
    tables,
    rpcCalls,
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === "apply_setup_choice") {
        const siteId = String(args.p_site_id);
        const site = (tables.sites ?? []).find((row) => row.id === siteId);
        if (site === undefined) return { data: null, error: null };
        const id = `dest-${(tables.destinations ?? []).length + 1}`;
        (tables.destinations ??= []).push({
          id,
          site_id: siteId,
          kind: args.p_kind,
          config: null,
          health: "expired",
        });
        return { data: id, error: null };
      }
      return { data: null, error: null };
    },
    client: {
      rpc: (fn, args) => db.rpc(fn, args),
      from(table: string) {
        const filters: Filter[] = [];
        let updates: Row | null = null;
        let inserted: Row | null = null;
        let deleting = false;

        const rows = (): Row[] => (tables[table] ??= []);
        const matched = (): Row[] => rows().filter((row) => filters.every((f) => f(row)));

        const self = {
          select() {
            return self;
          },
          update(values: Row) {
            updates = values;
            return self;
          },
          // An `id` already held — or a `remeasure_of` already held — is
          // refused the way Postgres refuses it: a unique violation, and no
          // row written. The check itself is in `then()`, where the insert
          // is applied.
          delete() {
            deleting = true;
            return self;
          },
          insert(values: Row) {
            inserted = values;
            return self;
          },
          order() {
            return self;
          },
          eq(column: string, value: unknown) {
            filters.push((row) => row[column] === value);
            return self;
          },
          neq(column: string, value: unknown) {
            filters.push((row) => row[column] !== value);
            return self;
          },
          in(column: string, values: readonly unknown[]) {
            filters.push((row) => values.includes(row[column]));
            return self;
          },
          is(column: string, value: unknown) {
            filters.push((row) => (row[column] ?? null) === value);
            return self;
          },
          // PostgREST's `.not(column, "is", null)`, the only negation a caller uses.
          not(column: string, _operator: "is", value: unknown) {
            filters.push((row) => (row[column] ?? null) !== value);
            return self;
          },
          lt(column: string, value: unknown) {
            filters.push((row) => String(row[column]) < String(value));
            return self;
          },
          gt(column: string, value: unknown) {
            filters.push((row) => row[column] !== undefined && String(row[column]) > String(value));
            return self;
          },
          gte(column: string, value: unknown) {
            filters.push((row) => String(row[column]) >= String(value));
            return self;
          },
          limit() {
            return self;
          },
          range: () => self,
          // PostgREST's `.single()`: exactly one matched row, or an error.
          single() {
            const hit = matched();
            return Promise.resolve(
              hit.length === 1
                ? { data: { ...hit[0] }, error: null }
                : { data: null, error: { message: `expected one row, matched ${hit.length}`, code: "PGRST116" } }
            );
          },
          then(resolve: (v: { data: Row[]; error: { message: string; code: string } | null }) => unknown) {
            if (inserted !== null) {
              const row = inserted;
              // `scans_one_remeasure_per_pass` (issue 886) refuses a second
              // automatic re-measure of one cut-short pass, the same way
              // the primary key refuses an id already held.
              const duplicate =
                (row.id !== undefined && rows().some((held) => held.id === row.id)) ||
                (row.remeasure_of != null &&
                  rows().some((held) => held.remeasure_of === row.remeasure_of));
              if (duplicate) {
                const error = { message: "duplicate key value violates unique constraint", code: "23505" };
                return Promise.resolve({ data: [], error }).then(resolve);
              }
              rows().push(...[row].flat().map((one) => ({ ...one })));
              return Promise.resolve({ data: [{ ...row }], error: null }).then(resolve);
            }
            const hit = matched();
            if (deleting) tables[table] = rows().filter((row) => !hit.includes(row));
            if (updates !== null) for (const row of hit) Object.assign(row, updates);
            return Promise.resolve({ data: hit, error: null }).then(resolve);
          },
        };
        return self;
      },
    },
  };

  return db;
}
