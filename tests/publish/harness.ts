// tests/publish/harness.ts — the database double the publishing suites
// share. Not a suite of its own: vitest collects `*.test.ts`.
//
// A PostgREST-shaped fake that actually *stores* rows and actually applies
// the filters, because the properties BUILD §9 asks for are properties of
// what the database does: the unique index that refuses a second post, the
// conflict clause that refuses only a delivered row, the ordering a resume
// drains in. A mock that answered from a fixed list would pass whether or
// not any of them held.
import { applyEnvFixture } from "../mail/env-fixture";

// `src/lib/config/env` validates `process.env` once, at module load, throwing on a missing
// binding. Applying the fixture here — at the top of the module every
// publishing suite imports before the module under test — is what makes
// that load succeed. Reused rather than copied a third time: the bindings
// are the same bindings.
applyEnvFixture();

export type Row = Record<string, unknown>;

export interface RecordedQuery {
  table: string;
  verb: "select" | "insert" | "update" | "delete";
  columns?: string;
  values?: Row;
  filters: { op: string; column: string; value: unknown }[];
}

export interface UniqueIndex {
  table: string;
  columns: string[];
  /** A partial index's predicate. `destinations` carries one — unique on
   *  `(site_id) where deleted_at is null` — and without it the double this
   *  suite runs against would accept a second live destination the real
   *  database refuses. */
  where?: (row: Row) => boolean;
}

export interface FakeDb {
  tables: Map<string, Row[]>;
  uniqueIndexes: UniqueIndex[];
  rpcs: Map<string, (args: Row) => unknown>;
  queries: RecordedQuery[];
  rpcCalls: { fn: string; args: Row }[];
  client: unknown;
  /** Tables whose reads answer an error, the way an unreachable database
   *  does. Writes are untouched. */
  unreadable: Set<string>;
  /** Tables whose updates answer an error, the way a lost connection does. */
  unwritable: Set<string>;
  seed(table: string, rows: Row[]): void;
  rows(table: string): Row[];
  reset(): void;
}

const UNIQUE_VIOLATION = "23505";

function matches(row: Row, filters: RecordedQuery["filters"]): boolean {
  return filters.every((f) => {
    // A `meta->>key` filter reads the key inside the column, at any depth; a member that is an object is matched by its text.
    const [column, ...keys] = f.column.split(/->>?/);
    const held = keys.reduce<unknown>((at, key) => (at as Row | null | undefined)?.[key], row[column!]);
    const value = keys.length > 0 && typeof held === "object" && held !== null ? JSON.stringify(held) : held;
    switch (f.op) {
      case "eq":
        return value === f.value;
      case "neq":
        return value !== f.value;
      case "in":
        return (f.value as unknown[]).includes(value);
      case "gte":
        return value !== null && value !== undefined && String(value) >= String(f.value);
      case "lte":
        return value !== null && value !== undefined && String(value) <= String(f.value);
      case "gt":
        return value !== null && value !== undefined && String(value) > String(f.value);
      case "lt":
        return value !== null && value !== undefined && String(value) < String(f.value);
      // A `jsonb` list holding each asked object's own pairs.
      case "contains":
        return (JSON.parse(f.value as string) as Row[]).every((asked) => Array.isArray(value) && value.some((one: Row) => Object.entries(asked).every(([k, v]) => one?.[k] === v)));
      case "is-null":
        return value === null || value === undefined;
      case "not-is-null":
        return value !== null && value !== undefined;
      default:
        return true;
    }
  });
}

/** The embedding conventions the modules' own selects use:
 *  `sites(mode, veto_hours)`, `opportunities(proposed_slug)`, and — since
 *  issue #49's hosted edge — `drafts!inner(… opportunities!inner(…
 *  scans(created_at)))`. `!inner` changes which rows come back in
 *  PostgREST, not the shape of the embedding, so it is matched the same
 *  way; a row whose parent is missing is dropped, which is what `!inner`
 *  means. */
function names(columns: string, relation: string): boolean {
  return columns.includes(`${relation}(`) || columns.includes(`${relation}!inner(`);
}

/** `alias:column->key->>key`, as PostgREST answers it: the path's value under the alias, as text after `->>`. */
function project(columns: string, row: Row): Row {
  const out = { ...row };
  for (const [, alias, column, path] of columns.matchAll(/(\w+):(\w+)((?:->>?\w+)+)/g)) {
    if (row[column as string] === undefined || alias! in row) continue;
    const steps = [...path!.matchAll(/->(>?)(\w+)/g)];
    const value = steps.reduce<unknown>((held, [, , key]) => (held as Record<string, unknown> | null | undefined)?.[key!], row[column as string]);
    const text = steps.at(-1)![1] === ">";
    out[alias as string] = value === undefined || value === null ? null : text && typeof value !== "string" ? JSON.stringify(value) : value;
  }
  return out;
}

function embed(db: FakeDb, table: string, columns: string, row: Row): Row {
  const out = project(columns, row);
  if (names(columns, "sites")) {
    const site = db.rows("sites").find((s) => s.id === row.site_id) ?? null;
    // A destination's site carries its own embeds, as the hosted edge's one read nests them.
    out.sites = site !== null && table === "destinations" ? embed(db, "sites", columns, site) : site;
  }
  if (table === "sites" && names(columns, "publications")) {
    out.publications = db.rows("publications").filter((p) => p.site_id === row.id).map((p) => embed(db, "publications", columns, p));
  }
  // A site's owner, and its destinations as a list — the hosted edge's
  // serving question reads both (`account/billing/store.ts`).
  if (table === "sites" && names(columns, "users")) {
    out.users = db.rows("users").find((u) => u.id === row.user_id) ?? null;
  }
  if (table === "sites" && names(columns, "destinations")) {
    out.destinations = db.rows("destinations").filter((d) => d.site_id === row.id);
  }
  if (names(columns, "opportunities")) {
    const opportunity = db.rows("opportunities").find((o) => o.id === row.opportunity_id);
    out.opportunities = opportunity === undefined ? null : project(columns, opportunity);
  }
  if (names(columns, "drafts")) {
    const draft = db.rows("drafts").find((d) => d.id === row.draft_id) ?? null;
    out.drafts = draft === null ? null : embed(db, "drafts", columns, draft);
  }
  if (table === "leads" && names(columns, "scans")) out.scans = db.rows("scans").find((s) => s.id === row.scan_id) ?? null;
  if (names(columns, "scans") && table === "drafts") {
    const opportunity = out.opportunities as Row | null;
    if (opportunity !== null && opportunity !== undefined) {
      out.opportunities = {
        ...opportunity,
        scans: db.rows("scans").find((s) => s.id === opportunity.scan_id) ?? null,
      };
    }
  }
  return out;
}

export function fakeDb(): FakeDb {
  let nextId = 1;

  const db: FakeDb = {
    tables: new Map(),
    uniqueIndexes: [
      { table: "publications", columns: ["draft_id", "destination"] },
      {
        table: "destinations",
        columns: ["site_id"],
        where: (row) => row.deleted_at === null || row.deleted_at === undefined,
      },
    ],
    rpcs: new Map(),
    queries: [],
    rpcCalls: [],
    client: null,
    unreadable: new Set(),
    unwritable: new Set(),
    seed(table, rows) {
      db.tables.set(table, rows.map((row) => ({ ...row })));
    },
    rows(table) {
      let held = db.tables.get(table);
      if (held === undefined) {
        held = [];
        db.tables.set(table, held);
      }
      return held;
    },
    reset() {
      db.tables.clear();
      db.unreadable.clear();
      db.unwritable.clear();
      db.queries.length = 0;
      db.rpcCalls.length = 0;
    },
  };

  function builder(table: string) {
    const query: RecordedQuery = { table, verb: "select", filters: [] };
    db.queries.push(query);
    let ordering: { column: string; ascending: boolean }[] = [];
    let cap: number | null = null;
    let skip = 0;
    let inserted: Row[] | null = null;
    let insertError: { message: string; code?: string } | null = null;

    function selected(): Row[] {
      if (inserted !== null) return inserted;
      let out = db.rows(table).filter((row) => matches(row, query.filters));
      for (const order of [...ordering].reverse()) {
        out = [...out].sort((a, b) => {
          const av = String(a[order.column] ?? "");
          const bv = String(b[order.column] ?? "");
          // A made-up id ends in a counter, which orders as the database's number does.
          return (order.column === "id" ? av.localeCompare(bv, "en", { numeric: true }) : av < bv ? -1 : av > bv ? 1 : 0) * (order.ascending ? 1 : -1);
        });
      }
      // PostgREST answers at most 1,000 rows a request.
      out = out.slice(skip, skip + Math.min(cap ?? 1000, 1000));
      return out.map((row) => embed(db, table, query.columns ?? "", row));
    }

    function run(): { data: Row[] | null; error: { message: string; code?: string } | null } {
      if (insertError !== null) return { data: null, error: insertError };
      if (query.verb === "update" && db.unwritable.has(table)) return { data: null, error: { message: `stubbed write failure: ${table}` } };
      if (query.verb === "update") {
        const hits = db.rows(table).filter((row) => matches(row, query.filters));
        for (const row of hits) Object.assign(row, query.values);
        return { data: hits, error: null };
      }
      if (query.verb === "delete") {
        const kept = db.rows(table).filter((row) => !matches(row, query.filters));
        const gone = db.rows(table).filter((row) => matches(row, query.filters));
        db.tables.set(table, kept);
        return { data: gone, error: null };
      }
      if (db.unreadable.has(table)) return { data: null, error: { message: `stubbed read failure: ${table}` } };
      return { data: selected(), error: null };
    }

    const self = {
      select(columns: string) {
        query.columns = columns;
        return self;
      },
      eq(column: string, value: unknown) {
        query.filters.push({ op: "eq", column, value });
        return self;
      },
      neq(column: string, value: unknown) {
        query.filters.push({ op: "neq", column, value });
        return self;
      },
      in(column: string, value: unknown) {
        query.filters.push({ op: "in", column, value });
        return self;
      },
      gte(column: string, value: unknown) {
        query.filters.push({ op: "gte", column, value });
        return self;
      },
      lte(column: string, value: unknown) {
        query.filters.push({ op: "lte", column, value });
        return self;
      },
      gt(column: string, value: unknown) {
        query.filters.push({ op: "gt", column, value });
        return self;
      },
      lt(column: string, value: unknown) {
        query.filters.push({ op: "lt", column, value });
        return self;
      },
      delete() {
        query.verb = "delete";
        return self;
      },
      /** PostgREST's `is.`, which takes `null`, `true` and `false` — the
       *  three values SQL's `IS` compares against. `publications.verify` is
       *  read through the null form (the partial index the 24-hour check
       *  selects on is `(verify_due_at) where verify is null`); the current
       *  scan is read through `is("is_current", true)`, and treating that
       *  as a null test silently dropped every row that had it set. */
      is(column: string, value: unknown) {
        query.filters.push({ op: value === null ? "is-null" : "eq", column, value });
        return self;
      },
      /** Recorded, and like every operator `matches` does not model, passes every row. */
      or(value: string) {
        query.filters.push({ op: "or", column: "", value });
        return self;
      },
      contains(column: string, value: unknown) {
        query.filters.push({ op: "contains", column, value });
        return self;
      },
      like(column: string, value: unknown) {
        query.filters.push({ op: "like", column, value });
        return self;
      },
      not(column: string, operator: string, value: unknown) {
        query.filters.push({ op: `not-${operator}-${String(value)}`, column, value });
        return self;
      },
      order(column: string, opts: { ascending: boolean } = { ascending: true }) {
        ordering = [...ordering, { column, ascending: opts.ascending }];
        return self;
      },
      limit(count: number) {
        cap = count;
        return self;
      },
      range(from: number, to: number) {
        [skip, cap] = [from, to - from + 1];
        return self;
      },
      insert(values: Row | Row[]) {
        if (Array.isArray(values)) {
          for (const one of values) self.insert(one);
          return self;
        }
        query.verb = "insert";
        query.values = values;
        const index = db.uniqueIndexes.find((i) => i.table === table);
        if (
          index !== undefined &&
          (index.where === undefined || index.where(values)) &&
          db
            .rows(table)
            .some(
              (row) =>
                (index.where === undefined || index.where(row)) &&
                index.columns.every((c) => row[c] === values[c])
            )
        ) {
          insertError = { message: "duplicate key value violates unique constraint", code: UNIQUE_VIOLATION };
          return self;
        }
        const row = { id: `${table}-${nextId++}`, ...values };
        db.rows(table).push(row);
        inserted = [row];
        return self;
      },
      /** PostgREST's upsert on its conflict columns (`id` by default): a row equal on all of them is merged, or left
       *  as it is and not returned with `ignoreDuplicates`, else inserted. */
      upsert(values: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
        const keys = (opts?.onConflict ?? "id").split(",").map((k) => k.trim());
        for (const one of [values].flat()) {
          const hit = keys.every((k) => k in one) ? db.rows(table).find((row) => keys.every((k) => row[k] === one[k])) : undefined;
          if (hit === undefined) self.insert(one);
          else if (opts?.ignoreDuplicates !== true) {
            query.verb = "insert";
            query.values = one;
            inserted = [Object.assign(hit, one)];
          } else inserted ??= [];
        }
        return self;
      },
      update(values: Row) {
        query.verb = "update";
        query.values = values;
        return self;
      },
      single() {
        const { data, error } = run();
        if (error !== null) return Promise.resolve({ data: null, error });
        const [first] = data ?? [];
        return Promise.resolve(
          first === undefined
            ? { data: null, error: { message: "no rows" } }
            : { data: first, error: null }
        );
      },
      maybeSingle() {
        const { data, error } = run();
        if (error !== null) return Promise.resolve({ data: null, error });
        return Promise.resolve({ data: (data ?? [])[0] ?? null, error: null });
      },
      then(resolve: (value: { data: Row[] | null; error: unknown }) => unknown) {
        return Promise.resolve(run()).then(resolve);
      },
    };
    return self;
  }

  db.client = {
    from: (table: string) => builder(table),
    rpc: (fn: string, args: Row) => {
      db.rpcCalls.push({ fn, args });
      const impl = db.rpcs.get(fn);
      if (impl === undefined) return Promise.resolve({ data: null, error: { message: `no such function: ${fn}` } });
      try {
        return Promise.resolve({ data: impl(args), error: null });
      } catch (error) {
        return Promise.resolve({ data: null, error: { message: String(error) } });
      }
    },
  };

  return db;
}

/**
 * `fetches_site_spend_since(site, since)`, as the migration writes it
 * (issue 885): the ledger rows of every scan this site owns, from the
 * boundary forward.
 *
 * Registered beside a suite's own `fetches_spend_since`, because a paid
 * call now reads both — the product's day and the site's — and a read this
 * fake cannot answer holds the call exactly as an unreadable ledger does
 * (issue 792). A suite that means to exercise *that* arm deletes the
 * entry, the way it already deletes the product's.
 */
export function installSiteSpendRpc(db: FakeDb): void {
  db.rpcs.set("fetches_site_spend_since", (args: Row) => {
    const owned = new Set(
      db
        .rows("scans")
        .filter((row) => row.site_id === args.p_site_id)
        .map((row) => row.id)
    );
    return db
      .rows("fetches")
      .filter((row) => owned.has(row.scan_id))
      // A row inserted by a suite carries no `created_at`; the column's
      // default is now(), so it counts toward today.
      .filter((row) => row.created_at === undefined || String(row.created_at) >= String(args.p_since))
      .reduce((total, row) => total + Number(row.cost_cents ?? 0), 0);
  });
}

/**
 * `publish_transition`, as the migration writes it: one statement that sets
 * the state, appends the record, maintains `publishable_since` and records a
 * customer's approval — guarded
 * by `where … and state = p_from`, the optimistic lock two concurrent movers
 * race on.
 */
export function installTransitionRpc(db: FakeDb): void {
  // `publish_delivered`, as the migration writes it: the delivery and the versions it replaces, in one write.
  db.rpcs.set("publish_delivered", (args: Row) => {
    if (db.unwritable.has("publications")) throw new Error("stubbed write failure: publications");
    const values = args.p_row as Row;
    if (values.made_live_by_us == null) throw new Error("null value in column made_live_by_us violates not-null constraint");
    const row = db.rows("publications").find((each) => each.id === args.p_id);
    if (row !== undefined) Object.assign(row, values, { search_reading: values.search_reading ?? row.search_reading ?? null });
    for (const old of db.rows("publications")) {
      if ((args.p_replaced as string[]).includes(old.id as string) && old.published_at != null && old.unpublished_at == null) {
        Object.assign(old, { unpublished_at: values.published_at, unpublish_outcome: "replaced" });
      }
    }
    return null;
  });
  db.rpcs.set("publish_transition", (args: Row) => {
    const draftId = args.p_draft_id as string;
    const from = args.p_from as string;
    const to = args.p_to as string;
    const row = db.rows("drafts").find((d) => d.id === draftId && d.state === from);
    if (row === undefined) return false;
    row.state = to;
    row.transitions = [...((row.transitions as unknown[]) ?? []), args.p_record];
    if (["in_review", "approved", "failed"].includes(to)) {
      row.publishable_since = row.publishable_since ?? new Date().toISOString();
    } else if (["published", "skipped", "unpublished"].includes(to)) {
      row.publishable_since = null;
    }
    return true;
  });
}
