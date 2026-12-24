// tests/publish/machine/claim-recheck.test.ts — BUILD §8 hard rule 4 ·
// REQ-053 c5, at the hand-off gate.
//
// REQ-053 criterion 5, verbatim: "no approval, schedule or retry can put a
// page carrying a forbidden claim on the customer's site."
//
// `src/lib/generate/claims/outstanding.ts` says in its own header that it
// "cannot compel its own call" — the promise is kept at the publishing
// engine's one gate, and "removing that call passes every test in that
// directory". This file is the test that does not pass when it is removed.
//
// **The predicate is the real one.** `claimRecheckOutstanding` and
// `outstandingMatch` are taken from `DEFAULT_GUARD_DEPS` and run against a
// seeded database, so what is asserted is the page's own words against the list and
// not a stub agreeing with the test. Every other guard is opened, because
// a page held by something else would prove nothing about this one.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { transition, type GuardDeps } from "@/lib/publish/machine";
import { DEFAULT_GUARD_DEPS } from "@/lib/publish/machine/guards";
import { claim } from "@/lib/publish/attempt/claim";
import { listHash } from "@/lib/generate/claims/hash";
import type { Actor, State } from "@/lib/publish/types";

const CUSTOMER: Actor = { kind: "customer", userId: "u1" };
const SYSTEM: Actor = { kind: "system", job: "publish/execute" };
const AT = new Date(Date.UTC(2026, 8, 15, 12, 0, 0));

/** The customer's own words. Never model output — that is the whole point
 *  of `outstandingMatch` returning the stored entry rather than a reason. */
const ENTRY = "HIPAA compliant";
const LIST = [ENTRY];

/** Every guard open **except** the claim re-check, which is the real
 *  predicate reading the seeded rows. */
function deps(over: Partial<GuardDeps> = {}): GuardDeps {
  return {
    claimRecheckOutstanding: DEFAULT_GUARD_DEPS.claimRecheckOutstanding,
    outstandingMatch: DEFAULT_GUARD_DEPS.outstandingMatch,
    reachKitStopped: async () => false,
    isPublishingOn: async () => true,
    hasCeilingRoom: async () => true,
    destinationWorking: async () => true,
    rule: { becomesPublishable: () => true },
    ...over,
  };
}

function seed(state: State, claimCheck: unknown, over: Row = {}): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [
    {
      id: "s1",
      veto_hours: 24,
      publish_time: "09:00:00",
      timezone: "UTC",
      publishing_enabled: true,
      do_not_claim: LIST,
    },
  ]);
  db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", health: "ok", config: {} }]);
  db.seed("drafts", [
    {
      id: "d1",
      site_id: "s1",
      state,
      transitions: [],
      hard_rules_passed: true,
      publishable_since: null,
      veto_deadline: null,
      opportunity_id: "o1",
      claim_check: claimCheck,
      title: "Our security page",
      body_md: claimCheck === CURRENT ? "How we store your files." : `We are ${ENTRY}.`,
      meta: {},
      ...over,
    },
  ]);
  db.seed("publications", []);
}

/** A check that passed against a list the site no longer holds — the state
 *  REQ-053 c5 calls outstanding, reached the instant the customer saved a
 *  change to their list. */
const STALE = { state: "passed", listHash: listHash(["something else entirely"]), at: AT.toISOString() };
/** A check that passed against the list in force. */
const CURRENT = { state: "passed", listHash: listHash(LIST), at: AT.toISOString() };
/** A check that failed, naming the entry it matched. */
const FAILED = {
  state: "failed",
  listHash: listHash(LIST),
  at: AT.toISOString(),
  matchedEntry: ENTRY,
};

/**
 * REQ-053 c5's own list of occasions — "no approval, schedule or retry" —
 * as the five presses that reach a hand-off, with the edge each takes.
 *
 * Three edges and four occasions: `approved → publishing` is reached two
 * different ways, and a test that drove the edge once would not have shown
 * that the veto expiring and the publish time arriving are both held.
 */
const OCCASIONS: readonly { occasion: string; from: State; by: Actor; over?: Row }[] = [
  {
    occasion: "the veto window expires under autopilot",
    from: "approved",
    by: SYSTEM,
    over: { veto_deadline: "2026-09-14T09:00:00.000Z" },
  },
  { occasion: "the publish time arrives", from: "approved", by: SYSTEM },
  { occasion: "an automatic retry of a failed attempt", from: "failed", by: SYSTEM },
  { occasion: "the customer restarts a page that needs attention", from: "needs_attention", by: CUSTOMER },
];

beforeEach(() => {
  seed("approved", STALE);
});

describe("REQ-053 c5 — a page with a stale list hash is not handed over, on any of the four occasions", () => {
  it.each(OCCASIONS)("$occasion", async ({ from, by, over }) => {
    seed(from, STALE, over ?? {});
    const result = await transition("d1", "publishing", by, { at: AT, deps: deps() });
    expect(result).toMatchObject({
      ok: false,
      refused: "guard",
      failedGuard: "no_outstanding_claim_recheck",
      state: from,
    });
    // A hold, not a move: the page keeps the state it had and nothing was
    // appended, because `transition()` returns before the RPC.
    expect(db.rows("drafts")[0]?.state).toBe(from);
    expect(db.rows("drafts")[0]?.transitions).toEqual([]);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("the same four occasions hand the page over once a check has passed against the list in force", async () => {
    for (const { occasion, from, by, over } of OCCASIONS) {
      seed(from, CURRENT, over ?? {});
      const result = await transition("d1", "publishing", by, { at: AT, deps: deps() });
      expect(result, occasion).toEqual({ ok: true, state: "publishing" });
    }
  });
});

describe("the guard is the real predicate, not a literal", () => {
  it("a draft that never recorded a check is outstanding — the safe direction", async () => {
    seed("approved", null);
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    expect(result).toMatchObject({ failedGuard: "no_outstanding_claim_recheck" });
  });

  it("a check whose stored shape this build does not recognise is outstanding too", async () => {
    seed("approved", { state: "passed" });
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    expect(result).toMatchObject({ failedGuard: "no_outstanding_claim_recheck" });
  });

  it("re-ordering and re-casing the customer's list does not hold a page — the hash is normalised", async () => {
    seed("approved", CURRENT);
    db.rows("sites")[0]!.do_not_claim = ["  hipaa   COMPLIANT  "];
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    expect(result).toEqual({ ok: true, state: "publishing" });
  });

  it("adding an entry holds every waiting page that states it, with no job run and nothing written", async () => {
    seed("approved", CURRENT, { body_md: "Our kit is FDA approved." });
    db.rows("sites")[0]!.do_not_claim = [ENTRY, "FDA approved"];
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    expect(result).toMatchObject({ failedGuard: "no_outstanding_claim_recheck" });
    expect(db.rpcCalls).toHaveLength(0);
  });
});

describe("a held page names the entry it matched, in the customer's own words", () => {
  it("a failed check names its entry on the refusal", async () => {
    seed("approved", FAILED);
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    expect(result).toMatchObject({
      failedGuard: "no_outstanding_claim_recheck",
      matchedEntry: ENTRY,
    });
    // The customer's own words, not a reason code and not model output.
    expect(db.rows("sites")[0]?.do_not_claim).toContain(ENTRY);
  });

  it("the entry never reaches the log line, which carries ids and closed-union names only", async () => {
    seed("approved", FAILED);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    await transition("d1", "publishing", SYSTEM, { at: AT, deps: deps() });
    spy.mockRestore();
    expect(lines.join("\n")).toContain("no_outstanding_claim_recheck");
    expect(lines.join("\n")).not.toContain(ENTRY);
  });
});

describe("the attempt path reports the hold as its own word", () => {
  it("`claim()` holds at `claim_recheck` and writes no publication", async () => {
    seed("approved", FAILED);
    const result = await claim({ draftId: "d1", destination: "hosted", by: SYSTEM, at: AT, deps: deps() });
    expect(result).toEqual({
      ok: false,
      reason: "held",
      heldBy: "claim_recheck",
      matchedEntry: ENTRY,
    });
    // ADR-080's row is written *before* the destination call, so a hold
    // that let one be written would be a post this page must never get.
    expect(db.rows("publications")).toHaveLength(0);
    expect(db.rows("drafts")[0]?.state).toBe("approved");
  });

  it("a clean page checked against an older list goes out: it is matched again, not held", async () => {
    seed("approved", STALE, { body_md: "How we store your files." });
    expect(await claim({ draftId: "d1", destination: "hosted", by: SYSTEM, at: AT, deps: deps() })).toMatchObject({ ok: true });
  });

  it("a passing check lets the claim through — the hold is the guard's, not the claim's", async () => {
    seed("approved", CURRENT);
    const result = await claim({ draftId: "d1", destination: "hosted", by: SYSTEM, at: AT, deps: deps() });
    expect(result).toMatchObject({ ok: true, attemptNo: 1 });
  });
});
