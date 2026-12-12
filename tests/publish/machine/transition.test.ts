// tests/publish/machine/transition.test.ts — BUILD §9's one mover.
//
// Every move outside the fifteen is refused **with the state unchanged and
// nothing appended**; every guarded edge is refused by each of its guards in
// turn, naming the one that said no; and the record is appended in the same
// statement that sets the state, so a state that moved without a record is
// unrepresentable.
//
// The archived plan is WO-209.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import {
  DEFAULT_GUARD_DEPS,
  STATES,
  TRANSITIONS,
  transition,
  type GuardDeps,
} from "@/lib/publish/machine";
import type { Actor, State, TransitionRecord } from "@/lib/publish/types";

const CUSTOMER: Actor = { kind: "customer", userId: "u1" };
const SYSTEM: Actor = { kind: "system", job: "publish/execute" };
const AT = new Date(Date.UTC(2026, 8, 15, 12, 0, 0));

/** Every guard open. A test that wants one shut says which. */
function openDeps(over: Partial<GuardDeps> = {}): GuardDeps {
  return {
    claimRecheckOutstanding: async () => false,
    outstandingMatch: async () => null,
    reachKitStopped: async () => false,
    isPublishingOn: async () => true,
    hasCeilingRoom: async () => true,
    destinationWorking: async () => true,
    rule: { becomesPublishable: () => true },
    ...over,
  };
}

function seedDraft(state: State, over: Row = {}): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [{ id: "s1", mode: "autopilot", veto_hours: 24, publishing_enabled: true }]);
  db.seed("drafts", [
    {
      id: "d1",
      site_id: "s1",
      state,
      veto_deadline: null,
      approved_at: null,
      transitions: [],
      hard_rules_passed: true,
      publishable_since: null,
      ...over,
    },
  ]);
}

function draftRow(): Row {
  const row = db.rows("drafts")[0];
  if (row === undefined) throw new Error("no draft row");
  return row;
}

beforeEach(() => {
  db.reset();
  installTransitionRpc(db);
});

describe("every move outside the fifteen is refused with the state unchanged", () => {
  const pairs: [State, State][] = STATES.flatMap((from) =>
    STATES.map((to) => [from, to] as [State, State])
  );
  const members = new Set(TRANSITIONS.map(([f, t]) => `${f}→${t}`));
  const nonMembers = pairs.filter(([f, t]) => !members.has(`${f}→${t}`));

  it("all 100 ordered pairs are accounted for: 17 members, 83 not", () => {
    expect(pairs.length).toBe(100);
    expect(nonMembers.length).toBe(83);
  });

  it.each(nonMembers)("%s → %s is refused as not_a_transition", async (from, to) => {
    seedDraft(from);
    const result = await transition("d1", to, CUSTOMER, { at: AT, deps: openDeps() });
    expect(result).toEqual({ ok: false, refused: "not_a_transition", state: from });
    expect(draftRow().state).toBe(from);
    expect(draftRow().transitions).toEqual([]);
    expect(db.rpcCalls).toHaveLength(0);
  });
});

describe("no move leaves skipped, nor unpublished without the customer's own take-down", () => {
  it.each(["skipped", "unpublished"] as const)(
    "%s is the source of no move that succeeds",
    async (terminal) => {
      for (const to of STATES) {
        seedDraft(terminal);
        const result = await transition("d1", to, CUSTOMER, { at: AT, deps: openDeps() });
        expect(result.ok, `${terminal}→${to}`).toBe(false);
        expect(draftRow().state).toBe(terminal);
      }
    }
  );
});

describe("put back (issue 1532): only the customer, only after their own take-down, only for 7 days", () => {
  const takenDown = (at: Date, over: Partial<TransitionRecord> = {}): TransitionRecord => ({
    from: "published",
    to: "unpublished",
    actor: CUSTOMER,
    reason: "take_down",
    at: at.toISOString(),
    ...over,
  });
  const DAY = 86_400_000;

  it("the customer puts back a page they took down six days ago", async () => {
    seedDraft("unpublished", { transitions: [takenDown(new Date(AT.getTime() - 6 * DAY))] });
    const result = await transition("d1", "published", CUSTOMER, { at: AT, reason: "put_back" });
    expect(result).toEqual({ ok: true, state: "published" });
    expect((draftRow().transitions as TransitionRecord[]).map((move) => move.reason)).toEqual(["take_down", "put_back"]);
  });

  it("the system never puts a page back", async () => {
    seedDraft("unpublished", { transitions: [takenDown(new Date(AT.getTime() - DAY))] });
    const result = await transition("d1", "published", SYSTEM, { at: AT });
    expect(result).toEqual({ ok: false, refused: "guard", failedGuard: "customer_initiated", state: "unpublished" });
  });

  it("not after 7 days, and not after a take-down that was not the customer's own", async () => {
    for (const record of [
      takenDown(new Date(AT.getTime() - 7 * DAY)),
      takenDown(new Date(AT.getTime() - DAY), { reason: "unpublish" }),
      takenDown(new Date(AT.getTime() - DAY), { actor: { kind: "system", job: "content/recheck" } }),
    ]) {
      seedDraft("unpublished", { transitions: [record] });
      const result = await transition("d1", "published", CUSTOMER, { at: AT });
      expect(result).toEqual({ ok: false, refused: "guard", failedGuard: "put_back_window", state: "unpublished" });
    }
  });
});

describe("the system restores an earning address once, never a page the customer took down", () => {
  const RESTORER: Actor = { kind: "system", job: "weekly/refresh" };
  const down = (actor: Actor, reason: string): TransitionRecord => ({ from: "published", to: "unpublished", actor, reason, at: AT.toISOString() });
  const restore = (earning: { impressions: number | null; restoredBefore: boolean }) =>
    transition("d1", "published", RESTORER, { at: AT, reason: "restore:earning", earning });

  it("a version a move took down returns where its address earns, and the record names the reason", async () => {
    seedDraft("unpublished", { transitions: [down(SYSTEM, "moved")] });
    expect(await restore({ impressions: 40, restoredBefore: false })).toEqual({ ok: true, state: "published" });
    expect((draftRow().transitions as TransitionRecord[]).at(-1)?.reason).toBe("restore:earning");
  });

  it("is refused after the customer's take-down, for an unmeasured or unearning address, and a second time", async () => {
    const cases: [TransitionRecord[], number | null, boolean, string][] = [
      [[down(CUSTOMER, "take_down")], 40, false, "unpublished_by_move"],
      [[down(CUSTOMER, "take_down"), { ...down(CUSTOMER, "put_back"), from: "unpublished", to: "published" }, down(SYSTEM, "moved")], 40, false, "unpublished_by_move"],
      [[down(SYSTEM, "moved")], null, false, "address_earning"],
      [[down(SYSTEM, "moved")], 0, false, "address_earning"],
      [[down(SYSTEM, "moved")], 40, true, "address_not_restored"],
      [[{ ...down(RESTORER, "restore:earning"), from: "unpublished", to: "published" }, down(SYSTEM, "moved")], 40, false, "address_not_restored"],
    ];
    for (const [transitions, impressions, restoredBefore, failedGuard] of cases) {
      seedDraft("unpublished", { transitions });
      expect(await restore({ impressions, restoredBefore })).toEqual({ ok: false, refused: "guard", failedGuard, state: "unpublished" });
    }
  });
});

describe("a move that is one of the fifteen moves the page and records it", () => {
  it("in_review → skipped: the customer's veto, recorded with who and why", async () => {
    seedDraft("in_review");
    const result = await transition("d1", "skipped", CUSTOMER, { at: AT, reason: "veto" });
    expect(result).toEqual({ ok: true, state: "skipped" });
    expect(draftRow().state).toBe("skipped");
    const [record] = draftRow().transitions as TransitionRecord[];
    expect(record).toEqual({
      from: "in_review",
      to: "skipped",
      actor: CUSTOMER,
      reason: "veto",
      at: AT.toISOString(),
    });
  });

  it("the record is appended, never rewritten", async () => {
    seedDraft("planned");
    await transition("d1", "generating", SYSTEM, { at: AT, deps: openDeps() });
    await transition("d1", "in_review", SYSTEM, { at: AT, deps: openDeps() });
    const records = draftRow().transitions as TransitionRecord[];
    expect(records.map((r) => `${r.from}→${r.to}`)).toEqual([
      "planned→generating",
      "generating→in_review",
    ]);
  });

  it("the state and the record are one statement — the mover never issues two writes", async () => {
    seedDraft("in_review");
    await transition("d1", "approved", CUSTOMER, { at: AT, deps: openDeps() });
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["publish_transition"]);
    expect(db.queries.filter((q) => q.verb === "update")).toHaveLength(0);
  });

  it("a page that moved under us is refused, and nothing is claimed about where it is now", async () => {
    seedDraft("in_review");
    // The optimistic lock: the row is no longer in the state the edge was
    // checked against, so the update matches nothing.
    draftRow().state = "approved";
    const result = await transition("d1", "approved", CUSTOMER, { at: AT, deps: openDeps() });
    expect(result.ok).toBe(false);
  });
});

describe("a stopped page set aside by the recheck keeps its topic's rest as the stop left it", () => {
  const RECHECK: Actor = { kind: "system", job: "draft/recheck" };
  const stop = { from: "generating", to: "needs_attention", actor: { kind: "system", job: "draft/generate" }, reason: "rules:plain_prose", at: AT.toISOString() };

  it.each([
    ["the recheck's retire", RECHECK, null],
    ["the customer's skip", CUSTOMER, new Date(AT.getTime() + 28 * 86_400_000).toISOString()],
  ] as const)("%s: one record appended, earlier ones byte for byte, and rest_until %s", async (_, by, restUntil) => {
    seedDraft("needs_attention", { opportunity_id: "o1", transitions: [stop] });
    db.seed("opportunities", [{ id: "o1", site_id: "s1", status: "queued", rest_until: null, evidence: {} }]);
    const before = JSON.stringify(draftRow().transitions);
    expect(await transition("d1", "skipped", by, { at: AT, reason: "retired:plain_prose" })).toEqual({ ok: true, state: "skipped" });
    const records = draftRow().transitions as TransitionRecord[];
    expect([JSON.stringify(records.slice(0, -1)), records.at(-1)]).toEqual([`[${before.slice(1, -1)}]`, { from: "needs_attention", to: "skipped", actor: by, reason: "retired:plain_prose", at: AT.toISOString() }]);
    expect(db.rows("opportunities")[0]!.rest_until ?? null).toBe(restUntil);
  });
});

describe("REQ-092 c5 — a ReachKit stop holds a prepared page, it does not drop it", () => {
  it.each(["approved", "failed", "needs_attention"] as const)(
    "%s → publishing is refused by the stop, and the page keeps the state it holds",
    async (from) => {
      seedDraft(from, { publishable_since: "2026-09-10T00:00:00.000Z" });
      const result = await transition("d1", "publishing", SYSTEM, {
        at: AT,
        deps: openDeps({ reachKitStopped: async () => true }),
      });
      expect(result).toEqual({
        ok: false,
        refused: "guard",
        failedGuard: "reachkit_not_stopped",
        state: from,
      });
      // Held is the absence of an edge: nothing moved, nothing was
      // appended, and the page's place in the resume order is untouched.
      expect(draftRow().state).toBe(from);
      expect(draftRow().transitions).toEqual([]);
      expect(draftRow().publishable_since).toBe("2026-09-10T00:00:00.000Z");
      expect(db.rpcCalls).toHaveLength(0);
    }
  );

  it("a draft in review when the stop begins is neither dropped nor marked published", async () => {
    // The ordinary autopilot route, driven under a stop. Approval is not an
    // attempt and is not held — §9 auto-approves on expiry and REQ-092
    // stops the *work*, not the customer's own window. The attempt that
    // follows is where the stop bites, and the page comes to rest in
    // `approved`: still in the pipeline, not `skipped`, not `published`.
    seedDraft("in_review", { publishable_since: "2026-09-11T00:00:00.000Z" });
    const stopped = openDeps({ reachKitStopped: async () => true });

    await transition("d1", "approved", SYSTEM, { at: AT, deps: stopped });
    const attempt = await transition("d1", "publishing", SYSTEM, { at: AT, deps: stopped });

    expect(attempt).toMatchObject({ failedGuard: "reachkit_not_stopped" });
    expect(draftRow().state).toBe("approved");
    expect(draftRow().state).not.toBe("skipped");
    expect(draftRow().state).not.toBe("published");
    // One record, the approval's — the stop appended none of its own.
    expect((draftRow().transitions as TransitionRecord[]).map((r) => r.to)).toEqual(["approved"]);
    expect(draftRow().publishable_since).toBe("2026-09-11T00:00:00.000Z");
  });

  it("the stop names itself even when the customer's switch is off too (ADR-011, REQ-092 c7)", async () => {
    // Both causes hold. The refusal reports ReachKit's stop and never the
    // pause — the customer is not sent to a setting of their own to fix
    // something that was never theirs.
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ reachKitStopped: async () => true, isPublishingOn: async () => false }),
    });
    expect(result).toMatchObject({ failedGuard: "reachkit_not_stopped" });
  });

  it("when the stop lifts, the same call is taken and the page publishes", async () => {
    seedDraft("approved", { publishable_since: "2026-09-10T00:00:00.000Z" });
    const held = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ reachKitStopped: async () => true }),
    });
    expect(held).toMatchObject({ ok: false, failedGuard: "reachkit_not_stopped" });

    const resumed = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ reachKitStopped: async () => false }),
    });
    expect(resumed).toEqual({ ok: true, state: "publishing" });
    expect(draftRow().state).toBe("publishing");
  });
});

describe("the named guards refuse the edge, each in its turn", () => {
  it("approved → publishing is refused by the switch, and the page is held in approved", async () => {
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ isPublishingOn: async () => false }),
    });
    expect(result).toEqual({
      ok: false,
      refused: "guard",
      failedGuard: "publishing_switch_on",
      state: "approved",
    });
    expect(draftRow().state).toBe("approved");
    expect(draftRow().transitions).toEqual([]);
  });

  it("approved → publishing is refused when the ceilings are full", async () => {
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ hasCeilingRoom: async () => false }),
    });
    expect(result).toMatchObject({ failedGuard: "within_ceilings", state: "approved" });
  });

  it("approved → publishing is refused when the destination is not working", async () => {
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ destinationWorking: async () => false }),
    });
    expect(result).toMatchObject({ failedGuard: "destination_working" });
  });

  it("approved → publishing is refused when the page is not yet publishable", async () => {
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({ rule: { becomesPublishable: () => false } }),
    });
    expect(result).toMatchObject({ failedGuard: "publishable_and_due" });
  });

  it("the first guard in list order wins, and the later ones are never asked", async () => {
    seedDraft("approved");
    const ceilings = vi.fn(async () => true);
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: openDeps({
        rule: { becomesPublishable: () => false },
        hasCeilingRoom: ceilings,
      }),
    });
    expect(result).toMatchObject({ failedGuard: "publishable_and_due" });
    expect(ceilings).not.toHaveBeenCalled();
  });

  it("approved → publishing refuses a page whose edited text broke a hard rule (#789)", async () => {
    seedDraft("approved", { hard_rules_passed: false });
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: openDeps() });
    expect(result).toMatchObject({ failedGuard: "draft_passed_hard_rules", state: "approved" });
    expect(draftRow().state).toBe("approved");
  });

  it("needs_attention → publishing requires draft_passed_hard_rules, and names it when refused", async () => {
    seedDraft("needs_attention", { hard_rules_passed: false });
    const result = await transition("d1", "publishing", SYSTEM, { at: AT, deps: openDeps() });
    expect(result).toMatchObject({ failedGuard: "draft_passed_hard_rules", state: "needs_attention" });
  });

  it("needs_attention → generating is refused for a system actor", async () => {
    seedDraft("needs_attention");
    const result = await transition("d1", "generating", SYSTEM, { at: AT, deps: openDeps() });
    expect(result).toMatchObject({ failedGuard: "customer_initiated" });
  });

  it("the daily re-check takes a stopped page into review only when its hard rules passed, appending one record", async () => {
    const RECHECK: Actor = { kind: "system", job: "draft/recheck" };
    const stopped = [{ from: "generating", to: "needs_attention", actor: { kind: "system", job: "draft/generate" }, reason: "rules:title", at: AT.toISOString() }];
    seedDraft("needs_attention", { hard_rules_passed: false, transitions: stopped });
    expect(await transition("d1", "in_review", RECHECK, { at: AT, deps: openDeps() })).toMatchObject({ failedGuard: "draft_passed_hard_rules" });
    seedDraft("needs_attention", { transitions: stopped });
    expect(await transition("d1", "in_review", RECHECK, { at: AT, reason: "recheck:title", deps: openDeps() })).toEqual({ ok: true, state: "in_review" });
    expect(draftRow().transitions).toEqual([...stopped, { from: "needs_attention", to: "in_review", actor: RECHECK, reason: "recheck:title", at: AT.toISOString() }]);
  });

  it("needs_attention → generating is refused for a draft that entered review", async () => {
    seedDraft("needs_attention", {
      transitions: [
        { from: "generating", to: "in_review", actor: SYSTEM, at: AT.toISOString() },
        { from: "in_review", to: "skipped", actor: CUSTOMER, at: AT.toISOString() },
      ],
    });
    const result = await transition("d1", "generating", CUSTOMER, { at: AT, deps: openDeps() });
    expect(result).toMatchObject({ failedGuard: "never_entered_review" });
  });

  it("needs_attention → generating is open to a customer whose draft never entered review", async () => {
    seedDraft("needs_attention");
    const result = await transition("d1", "generating", CUSTOMER, { at: AT, deps: openDeps() });
    expect(result).toEqual({ ok: true, state: "generating" });
  });

  it("the stop edges carry no guard, so a customer can always stop a page", async () => {
    for (const [from, to] of [
      ["planned", "skipped"],
      ["in_review", "skipped"],
      ["needs_attention", "skipped"],
    ] as const) {
      seedDraft(from);
      const result = await transition("d1", to, CUSTOMER, {
        at: AT,
        deps: openDeps({
          isPublishingOn: async () => false,
          hasCeilingRoom: async () => false,
          destinationWorking: async () => false,
          rule: { becomesPublishable: () => false },
        }),
      });
      expect(result, `${from}→${to}`).toEqual({ ok: true, state: to });
    }
  });
});

describe("the default publishable rule refuses until the veto leaf is built", () => {
  it("approved → publishing is held, not taken, and the page keeps its state", async () => {
    seedDraft("approved");
    const result = await transition("d1", "publishing", SYSTEM, {
      at: AT,
      deps: {
        claimRecheckOutstanding: async () => false,
        outstandingMatch: async () => null,
        reachKitStopped: async () => false,
        isPublishingOn: async () => true,
        hasCeilingRoom: async () => true,
        destinationWorking: async () => true,
        rule: { becomesPublishable: () => false },
      },
    });
    expect(result).toMatchObject({ refused: "guard", failedGuard: "publishable_and_due" });
    expect(draftRow().state).toBe("approved");
  });
});

describe("the one log line carries no secret and no sentence", () => {
  it("names the draft, the edge, the actor kind and the outcome — and nothing else", async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((first: unknown) => {
      if (typeof first === "string") lines.push(first);
    });
    seedDraft("in_review");
    await transition("d1", "approved", CUSTOMER, { at: AT, deps: openDeps() });
    spy.mockRestore();

    const record = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(record).toEqual({
      event: "publish_transition",
      draftId: "d1",
      from: "in_review",
      to: "approved",
      actor: "customer",
      outcome: "moved",
    });
    // The actor's own id is not in the line: the record on the row carries
    // who, and the log carries only that it was a person.
    expect(JSON.stringify(record)).not.toContain("u1");
  });
});

describe("a draft that does not exist moves nothing", () => {
  it("is refused without a write", async () => {
    db.seed("drafts", []);
    const result = await transition("nope", "skipped", CUSTOMER, { at: AT, deps: openDeps() });
    expect(result.ok).toBe(false);
    expect(db.rpcCalls).toHaveLength(0);
  });
});

describe("a system move never crosses the customer's hold on a live page (SPEC §6, §7), hosted and WordPress alike", () => {
  const ALL = ["edited", "taken_down", "stopped"] as const;
  const HOLD: Record<(typeof ALL)[number], Row> = { edited: { meta: { first_edited_at: "2026-09-01T00:00:00.000Z", last_saved_at: "2026-09-01T00:00:00.000Z" } }, taken_down: { transitions: [{ from: "published", to: "unpublished", actor: CUSTOMER, reason: "take_down", at: "2026-09-01T00:00:00.000Z" }] }, stopped: {} };
  const URL_OF = { hosted: "https://content.example.com/page", wordpress: "https://example.com/blog/page/" } as const;
  // An update's hold is the live version's at its address; a take-down's, the live draft's own.
  function seedHeld(hold: (typeof ALL)[number], destination: keyof typeof URL_OF, state: State, d1: Row = {}): void {
    const url = URL_OF[destination], live = state === "published" ? "d1" : "v0";
    seedDraft(state, { opportunity_id: "o1", meta: {}, ...d1, ...(live === "d1" ? HOLD[hold] : {}) });
    if (live === "v0") db.seed("drafts", [...db.rows("drafts"), { id: "v0", site_id: "s1", state: "published", meta: {}, transitions: [], ...HOLD[hold] }]);
    db.seed("publications", [{ id: "p0", site_id: "s1", draft_id: live, destination, live_url: url, published_at: "2026-09-01T00:00:00.000Z", unpublished_at: null }]);
    db.seed("opportunities", [{ id: "o1", site_id: "s1", family: "improve", target_ref: url }, ...(hold === "stopped" ? [{ id: "o0", site_id: "s1", type: "refresh_page", target_ref: url, status: "dismissed", stopped: true }] : [])]);
  }
  // A copied row is a system version of the live page, its meta the live meta plus its own mark.
  const MOVES: [string, State, State, string | undefined, Row | undefined, readonly string[]][] = [
    ["update", "approved", "publishing", undefined, undefined, ALL],
    ["update retried", "failed", "publishing", undefined, undefined, ALL],
    ["update resumed", "needs_attention", "publishing", undefined, undefined, ALL],
    ["fact correction", "approved", "publishing", undefined, { correction: { at: URL_OF.hosted } }, ALL],
    ["mend", "approved", "publishing", undefined, { mendOf: "v0" }, ALL],
    ["snippet", "approved", "publishing", undefined, { snippetOf: "v0" }, ALL],
    ["301 away", "published", "unpublished", "moved", undefined, ALL],
    ["rollback", "published", "unpublished", "restore:earning", undefined, ["edited", "taken_down"]],
    ["withdraw", "published", "unpublished", "unpublish", undefined, ["edited"]],
  ];
  const cases = MOVES.flatMap((move) => ALL.flatMap((hold) => (["hosted", "wordpress"] as const).map((dest) => [...move, hold, dest] as const)));

  it.each(cases)("%s (%s → %s) of a page the customer holds", async (_, from, to, reason, mark, refusedBy, hold, dest) => {
    const own = mark?.correction === undefined ? mark : { correction: { at: URL_OF[dest] } };
    seedHeld(hold, dest, from, own === undefined ? {} : { meta: { ...(HOLD[hold].meta as Row), ...own } });
    const result = await transition("d1", to, SYSTEM, { at: AT, deps: { ...openDeps(), customersHold: DEFAULT_GUARD_DEPS.customersHold! }, ...(reason === undefined ? {} : { reason }), earning: { impressions: 40, restoredBefore: false } });
    expect(result).toEqual(refusedBy.includes(hold) ? { ok: false, refused: "guard", failedGuard: "page_not_customers", state: from } : { ok: true, state: to });
    expect(draftRow().state).toBe(refusedBy.includes(hold) ? from : to);
  });

  it("the customer's own edit publishes over the page, and their take-down is theirs", async () => {
    const deps = { ...openDeps(), customersHold: DEFAULT_GUARD_DEPS.customersHold! };
    seedHeld("stopped", "wordpress", "approved", { meta: { first_edited_at: "2026-09-02T00:00:00.000Z", last_saved_at: "2026-09-02T00:00:00.000Z" } });
    expect(await transition("d1", "publishing", SYSTEM, { at: AT, deps })).toEqual({ ok: true, state: "publishing" });
    seedHeld("edited", "hosted", "approved", { meta: { first_edited_at: "2026-09-01T00:00:00.000Z", last_saved_at: "2026-09-03T00:00:00.000Z" } });
    expect(await transition("d1", "publishing", SYSTEM, { at: AT, deps })).toEqual({ ok: true, state: "publishing" });
    seedHeld("edited", "hosted", "published");
    expect(await transition("d1", "unpublished", CUSTOMER, { at: AT, deps, reason: "take_down" })).toEqual({ ok: true, state: "unpublished" });
  });
});
