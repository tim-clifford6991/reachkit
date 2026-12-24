// tests/scan/free/free-bounds.test.ts — the two free-path bounds issue 885
// adds (SPEC §2 Free scan bounds).
//
// What was already there is not re-tested here: `admission-check.test.ts`
// holds BP-012's order and its five original steps, and
// `admission-claim.test.ts` holds the claim and its race. This file is the
// two ways a script could still walk past all of them.
//
//  - **one network's day.** the hourly bound holds a network's *hour* — five
//    scans — and nothing bounded its day, so a script that waits ran 5 an
//    hour for 24 hours: 120 scans, 1440¢ at `CAPS.FREE_C`, more than half
//    the whole free path's worst case, from one address.
//  - **one domain's day.** The stored report that makes a repeat of one
//    address free is read at the report address (`resolve.ts` row 3) and
//    never here, and `POST /api/scan` calls straight into
//    `claimFreeScanSlot` — so one domain claimed from enough networks cost
//    12¢ every time, however many reports were already stored for it.
//
// The harness is a **row store**, not a per-step fixture: claims insert
// rows and the counting reads filter them, so "twenty scans from one
// network" is twenty claims rather than a number handed to the step under
// test. That is the only shape in which the last claim before a bound, the
// first refused after it, and the single owner alert between them can all
// be asserted at once.
import "../../generate/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAPS, DAILY_PRODUCT_CEILING, FREE_BOUNDS, FREE_DAY_C } from "@/lib/config/constants";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { SpendAlert } from "@/lib/costs/daily";

type Row = Record<string, unknown>;

const { rows } = vi.hoisted(() => ({ rows: [] as Row[] }));
/** `rate_limits`, as `take_rate_limits` keeps it. */
const counts: { scope: string; key: string; window_start: string; hits: number }[] = [];
let limiterDown = false;
/** What the spend ledgers answer. */
let spentCents = 0;

vi.mock("@/lib/db", () => ({ dbAdmin: () => client }));

const { admitFreeScan, claimFreeScanSlot, networkAdmits, networkKeyOf } = await import("@/lib/scan/admission");
const { refusalOf } = await import("@/app/(public)/scan/refused/no-report");
const { secondsUntilDayRollsOver } = await import("@/lib/costs/daily");
const { registerSpendAlertSink } = await import("@/lib/costs/sinks");

// ── The row store, as a PostgREST-shaped builder ────────────────────────

let nextId = 0;
/** While set, each read waits here until the test answers it, so reads can land in any order. */
let held: (() => void)[] | null = null;
let reads = 0;

function countsBuilder() {
  const within: [string, readonly string[]][] = [];
  const self = {
    select: () => self,
    in: (column: string, values: readonly string[]) => (within.push([column, values]), self),
    gte: (_: string, since: string) => ({
      then(resolve: (value: unknown) => unknown) {
        const data = counts.filter((c) => c.window_start >= since && within.every(([column, values]) => values.includes(String(c[column as "scope"]))));
        const answer = () => Promise.resolve(limiterDown ? { data: null, error: { message: "down" } } : { data, error: null }).then(resolve);
        const queue = held;
        return queue ? new Promise((r) => queue.push(() => r(answer()))) : answer();
      },
    }),
  };
  return self;
}

function take(a: { p_scopes: string[]; p_keys: string[]; p_window_s: number[]; p_max: number[] }): boolean {
  return a.p_scopes.map((scope, i) => {
    const windowMs = a.p_window_s[i]! * 1000;
    const window_start = new Date(Math.floor(Date.now() / windowMs) * windowMs).toISOString();
    let row = counts.find((c) => c.scope === scope && c.key === a.p_keys[i] && c.window_start === window_start);
    if (!row) counts.push((row = { scope, key: a.p_keys[i]!, window_start, hits: 0 }));
    return ++row.hits <= a.p_max[i]!;
  }).every(Boolean);
}

function builder(table: string) {
  const eq: [string, unknown][] = [];
  const gte: [string, unknown][] = [];
  let pending: Row | null = null;

  function matching(): Row[] {
    const held = table === "scans" ? rows : [];
    return held
      .filter((row) => eq.every(([column, value]) => row[column] === value))
      .filter((row) =>
        gte.every(([column, value]) => String(row[column]) >= String(value))
      )
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }

  const self = {
    select: () => self,
    eq(column: string, value: unknown) {
      eq.push([column, value]);
      return self;
    },
    gte(column: string, value: unknown) {
      gte.push([column, value]);
      return self;
    },
    is(column: string, value: unknown) {
      eq.push([column, value]);
      return self;
    },
    order: () => self,
    limit(n: number) {
      return {
        then(resolve: (value: { data: Row[]; error: null }) => unknown) {
          const answer = () => Promise.resolve({ data: matching().slice(0, n), error: null }).then(resolve);
          const queue = held;
          return queue ? new Promise((r) => queue.push(() => r(answer()))) : answer();
        },
      };
    },
    insert(row: Row) {
      pending = { id: `scan-${++nextId}`, created_at: new Date().toISOString(), ...row };
      rows.push(pending);
      return self;
    },
    single() {
      return Promise.resolve({ data: pending, error: null });
    },
  };
  return self;
}

const client = {
  from: (table: string) => (reads++, table === "rate_limits" ? countsBuilder() : builder(table)),
  // The day's product-wide ledger (`fetches_spend_since`): nothing spent unless a case says,
  // so the `daily` step's first question never refuses and what refuses
  // below can only be the bound under test.
  rpc: async (fn: string, args: Parameters<typeof take>[0]) => (reads++, { data: fn === "take_rate_limits" ? take(args) : spentCents, error: null }),
} as unknown as ReturnType<typeof import("@/lib/db").dbAdmin>;

const START = new Date("2026-09-18T00:00:00.000Z");
const MINUTE_MS = 60_000;

/** A claim, and then the row it wrote is marked finished — a `running` row
 *  is the in-flight refusal for its own network, which is a different
 *  bound and is `admission-check.test.ts`'s. */
async function claim(domain: string, network: ReturnType<typeof networkKeyOf>) {
  const result = await claimFreeScanSlot({
    domain: domain as CanonicalDomain,
    network,
    fromIncompleteRescan: false,
  });
  for (const row of rows) if (row.status === "running") row.status = "done";
  return result;
}

const NETWORK_A = networkKeyOf(new Headers({ "x-forwarded-for": "203.0.113.10" }));
const NETWORK_B = networkKeyOf(new Headers({ "x-forwarded-for": "198.51.100.7" }));

beforeEach(() => {
  rows.length = 0;
  counts.length = 0;
  limiterDown = false;
  spentCents = 0;
  nextId = 0;
  registerSpendAlertSink(null);
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
  registerSpendAlertSink(null);
});

it("free work at its share of the day is refused at the door, a re-run's too, as our own day, not the visitor's network", async () => {
  spentCents = FREE_DAY_C;
  const refused = await claim("one.example.com", NETWORK_A);
  const day = { refuse: "daily" as const, retryAfterSeconds: secondsUntilDayRollsOver(START) };
  expect(refused).toEqual({ claimed: false, refusal: day });
  expect(await networkAdmits(NETWORK_A)).toEqual(day);
  expect(refusalOf(day, START)).toEqual({ reason: "day-limit", retryAfterSeconds: day.retryAfterSeconds });
});

describe("one network's day (issue 885)", () => {
  it("one network's free day cannot reach the product's base daily ceiling", () => {
    expect(FREE_BOUNDS.scansPerIpPerDay * CAPS.FREE_C).toBeLessThan(DAILY_PRODUCT_CEILING.baseC);
  });

  /** Spaced so the hourly bound never bites: one claim every 65 minutes is
   *  at most one inside any hour, and twenty of them span 20.6 hours,
   *  still inside the 24-hour window the day bound counts over. A fresh
   *  domain each time, so the domain bound is not the thing refusing. */
  async function fillTheDay(network = NETWORK_A): Promise<void> {
    for (let i = 0; i < FREE_BOUNDS.scansPerIpPerDay; i++) {
      vi.setSystemTime(new Date(START.getTime() + i * 65 * MINUTE_MS));
      const result = await claim(`site-${i}.example.com`, network);
      expect(result.claimed, `claim ${i}`).toBe(true);
    }
  }

  it("a burst from one network is refused once it has had its day's scans", async () => {
    await fillTheDay();
    vi.setSystemTime(new Date(START.getTime() + FREE_BOUNDS.scansPerIpPerDay * 65 * MINUTE_MS));

    const refused = await claim("one-more.example.com", NETWORK_A);
    expect(refused.claimed).toBe(false);
    if (refused.claimed) throw new Error("unreachable");
    expect(refused.refusal).toMatchObject({ refuse: "network_daily" });
    // It promises a wait, and the wait is real: the day's window ends
    // whatever anyone does.
    if (!("retryAfterSeconds" in refused.refusal)) throw new Error("unreachable");
    expect(refused.refusal.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("a different network is not refused — the bound is one network's, not the product's", async () => {
    await fillTheDay();
    vi.setSystemTime(new Date(START.getTime() + FREE_BOUNDS.scansPerIpPerDay * 65 * MINUTE_MS));

    expect((await claim("stranger.example.com", NETWORK_B)).claimed).toBe(true);
  });

  it("the owner is told once — by the claim that filled the bound, not by the refusals after it", async () => {
    const seen: SpendAlert[] = [];
    registerSpendAlertSink((alert) => seen.push({ ...alert }));

    await fillTheDay();
    expect(seen).toEqual([
      {
        crossed: "ceiling",
        spentCents: FREE_BOUNDS.scansPerIpPerDay * 12,
        ceilingCents: FREE_BOUNDS.scansPerIpPerDay * 12,
        subject: { kind: "free-scan", bound: "network-day" },
      },
    ]);

    // Still inside the day the twenty were counted in.
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(new Date(START.getTime() + (FREE_BOUNDS.scansPerIpPerDay * 65 + i) * MINUTE_MS));
      expect((await claim(`refused-${i}.example.com`, NETWORK_A)).claimed).toBe(false);
    }
    expect(seen).toHaveLength(1);
  });

  it("a check does not consume an allowance: asking is not claiming", async () => {
    await fillTheDay();
    const before = JSON.stringify([rows, counts]);
    await admitFreeScan({ domain: "one-more.example.com" as CanonicalDomain, network: NETWORK_A });
    await admitFreeScan({ domain: "one-more.example.com" as CanonicalDomain, network: NETWORK_A });
    expect(JSON.stringify([rows, counts])).toBe(before);
  });

  it("a limiter that cannot be read refuses the scan and writes no row", async () => {
    limiterDown = true;
    expect(await claim("site.example.com", NETWORK_A)).toEqual({ claimed: false, refusal: { refuse: "unreadable" } });
    expect(rows).toEqual([]);
  });
});

describe("the admission order", () => {
  it("where two steps refuse at once, the earlier one in the order wins, whichever read lands first", async () => {
    const at = START.toISOString();
    for (let i = 0; i < FREE_BOUNDS.scansPerIpPerHour; i++) {
      await claim(`filled-${i}.example.com`, NETWORK_A);
    }
    rows.push({ id: "held", domain: "held.example.com", tier: "free", network_hash: NETWORK_A, created_at: at, status: "running" });
    held = [];
    const asked = admitFreeScan({ domain: "next.example.com" as CanonicalDomain, network: NETWORK_A });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const queue = held;
    held = null;
    // Every bound's read is out before any is answered; the last asked is answered first.
    expect(queue).toHaveLength(4);
    for (const answer of queue.reverse()) answer();
    expect(await asked).toMatchObject({ refuse: "in_flight", sameDomain: false });
  });

  it("with the kill switch on, nothing after it is read", async () => {
    vi.stubEnv("KILL_SWITCH", "true");
    vi.resetModules();
    try {
      const fresh = await import("@/lib/scan/admission");
      reads = 0;
      expect(await fresh.admitFreeScan({ domain: "next.example.com" as CanonicalDomain, network: NETWORK_A })).toEqual({ refuse: "switched_off" });
      // The takedown list and the cooldown, which come before it.
      expect(reads).toBe(2);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe("one domain's day (issue 885)", () => {
  const DOMAIN = "acme.example.com";

  /** Each from its own network, which is how the bound is reached in the
   *  first place: the per-network bounds never see the same key twice. */
  async function fillTheDomain(): Promise<void> {
    for (let i = 0; i < FREE_BOUNDS.scansPerDomainPerDay; i++) {
      vi.setSystemTime(new Date(START.getTime() + i * MINUTE_MS));
      const result = await claim(DOMAIN, networkKeyOf(new Headers({ "x-forwarded-for": `192.0.2.${i + 1}` })));
      expect(result.claimed, `claim ${i}`).toBe(true);
    }
  }

  it("one address is measured only so many times a day, whoever asks", async () => {
    await fillTheDomain();
    const refused = await claim(DOMAIN, networkKeyOf(new Headers({ "x-forwarded-for": "192.0.2.200" })));
    expect(refused.claimed).toBe(false);
    if (refused.claimed) throw new Error("unreachable");
    expect(refused.refusal).toMatchObject({ refuse: "domain_daily" });
  });

  it("another address from the same stranger is not refused", async () => {
    await fillTheDomain();
    expect((await claim("other.example.com", networkKeyOf(new Headers({ "x-forwarded-for": "192.0.2.200" })))).claimed).toBe(true);
  });

  it("the owner is told once, naming the bound and never the address", async () => {
    const seen: SpendAlert[] = [];
    registerSpendAlertSink((alert) => seen.push({ ...alert }));
    await fillTheDomain();
    await claim(DOMAIN, networkKeyOf(new Headers({ "x-forwarded-for": "192.0.2.200" })));
    await claim(DOMAIN, networkKeyOf(new Headers({ "x-forwarded-for": "192.0.2.201" })));

    expect(seen).toEqual([
      {
        crossed: "ceiling",
        spentCents: FREE_BOUNDS.scansPerDomainPerDay * 12,
        ceilingCents: FREE_BOUNDS.scansPerDomainPerDay * 12,
        subject: { kind: "free-scan", bound: "domain-day" },
      },
    ]);
    expect(JSON.stringify(seen)).not.toContain(DOMAIN);
  });
});
