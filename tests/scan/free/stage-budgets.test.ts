// tests/scan/free/stage-budgets.test.ts — issue #539
//
// The per-stage budget seam. What this suite decides: that the budgets add
// up to less than the two ceilings the pass actually has, and that a stage
// driven to its own budget ends there — bounded, with the pass's own
// ceilings untouched, so the stages after it still run and still measure.
//
// `budgets.ts` imports the pins and nothing else at run time (every other
// import is a type), so there is no database, no env and no vendor to
// double here.
import { afterEach, describe, expect, it, vi } from "vitest";

// `STAGES` is read below to prove no stage is missing a budget, and
// `stages.ts` reaches `dbAdmin()` for the one thing its event bus cannot
// answer — so the client is mocked here wholesale, the same way
// `tests/scan/free/stages.test.ts` mocks it. Nothing in this suite reaches
// a database; `budgets.ts` itself imports the pins and nothing else at run
// time (every other import it has is a type).
vi.mock("@/lib/db", () => ({ dbAdmin: vi.fn() }));

import { BATTERY, CAPS, PHRASING_RESERVE_C, PRICE_BOOK, SELECTION, STAGE_BUDGETS, TIMING } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import {
  MARKET_PURSE_CENTS,
  questionSerpReserveC,
  affordsSeed,
  twelveCentsAfter,
  withStageBudget,
} from "@/lib/scan/budgets";
import type { Bounds } from "@/lib/scan/ceilings";

const FREE = "high" as const;
const FREE_SERP_C = questionSerpReserveC(FREE);

/** The pass's own bounds, with nothing fired — the state a stage's budget
 *  has to be able to end a stage from. `stopNow` is the real implementation's
 *  order (time, then money) over these two answers. */
function passBounds(over: { expired?: boolean; capHit?: boolean; abandoned?: () => boolean } = {}): Bounds {
  const expired = over.expired ?? false;
  const capHit = over.capHit ?? false;
  const abandoned = over.abandoned ?? (() => false);
  let exhausted: "time_ceiling" | "spend_ceiling" | undefined;
  return {
    expired: () => expired,
    remainingMs: () => (expired ? 0 : TIMING.reportCeilingS * 1000),
    capHit: () => capHit,
    remainingCents: () => (capHit ? 0 : CAPS.FREE_C),
    stopNow: () => (expired ? "time_ceiling" : capHit ? "spend_ceiling" : null),
    siteUnreadable: () => undefined,
    unreadable: () => undefined,
    stageExhausted: (reason) => {
      exhausted = reason;
    },
    exhausted: () => exhausted,
    abandoned,
  };
}

function fakeCost(spentCents: () => number): CostContext {
  return { spentCents, capHit: () => false, degraded: () => false } as unknown as CostContext;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the market and the twelve share one purse (issue 835)", () => {
  it("the purse is the two rows, so the seed ladder is never paid on top of the twelve", () => {
    expect(MARKET_PURSE_CENTS).toBe(STAGE_BUDGETS.reading_your_market.cents + STAGE_BUDGETS.asking_the_twelve.cents);
    const others = Object.entries(STAGE_BUDGETS)
      .filter(([stage]) => stage !== "reading_your_market" && stage !== "asking_the_twelve")
      .reduce((total, [, b]) => total + b.cents, 0);
    expect(others + MARKET_PURSE_CENTS).toBeLessThanOrEqual(CAPS.FREE_C);
    expect(STAGE_BUDGETS.asking_the_twelve.cents).toBeGreaterThanOrEqual(BATTERY.QUESTIONS * FREE_SERP_C);
  });

  it("the twelve get what the market left of the purse — their own row at most, never below nothing", () => {
    expect(twelveCentsAfter(0)).toBe(STAGE_BUDGETS.asking_the_twelve.cents);
    expect(twelveCentsAfter(STAGE_BUDGETS.reading_your_market.cents)).toBe(STAGE_BUDGETS.asking_the_twelve.cents);
    expect(twelveCentsAfter(MARKET_PURSE_CENTS - 2)).toBeCloseTo(2);
    expect(twelveCentsAfter(MARKET_PURSE_CENTS + 1)).toBe(0);
  });

  it("a pass with no questions buys a seed while the purse holds it", () => {
    const seed = PRICE_BOOK.SUGGESTIONS_COST_C;
    expect(affordsSeed({ remainingCents: seed + 0.01, selected: 0, priority: FREE })).toBe(true);
    expect(affordsSeed({ remainingCents: seed, selected: 0, priority: FREE })).toBe(false);
  });

  it("a pass short of the minimum buys a seed only while the phrasing and that many SERPs still fit after it (issue 1235)", () => {
    const min = SELECTION.freeLadderMinQuestions;
    const floor = PRICE_BOOK.SUGGESTIONS_COST_C + PHRASING_RESERVE_C + min * FREE_SERP_C;
    expect(affordsSeed({ remainingCents: floor + 0.01, selected: 1, priority: FREE })).toBe(true);
    expect(affordsSeed({ remainingCents: floor, selected: 1, priority: FREE })).toBe(false);
    // More questions than the minimum: every one of them keeps its SERP.
    expect(affordsSeed({ remainingCents: floor + 0.01, selected: min + 1, priority: FREE })).toBe(false);
    expect(affordsSeed({ remainingCents: floor + FREE_SERP_C + 0.01, selected: min + 1, priority: FREE })).toBe(true);
  });

  it.each([0.7, 0.8, 0.9, 1.0])("a free scan whose profile cost %s¢ buys one more line of work with its first seed", (profileC) => {
    const remainingCents = MARKET_PURSE_CENTS - profileC - PRICE_BOOK.SUGGESTIONS_COST_C;
    expect(affordsSeed({ remainingCents, selected: BATTERY.QUESTIONS, priority: FREE })).toBe(true);
  });

  it("a pass on the normal queue holds back that queue's price, half the high-priority one", () => {
    expect(questionSerpReserveC("normal")).toBeCloseTo(FREE_SERP_C / 2);
    const between = PRICE_BOOK.SUGGESTIONS_COST_C + PHRASING_RESERVE_C + BATTERY.QUESTIONS * FREE_SERP_C;
    expect(affordsSeed({ remainingCents: between, selected: BATTERY.QUESTIONS, priority: "normal" })).toBe(true);
    expect(affordsSeed({ remainingCents: between, selected: BATTERY.QUESTIONS, priority: FREE })).toBe(false);
  });

  it("a stage handed the purse reads its remaining cents from the purse, never past the pass's own", async () => {
    let remaining = -1;
    await withStageBudget(
      {
        stage: "reading_your_market",
        bounds: passBounds(),
        cost: fakeCost(() => 0),
        applies: true,
        startedAt: new Date(),
        cents: MARKET_PURSE_CENTS,
      },
      async (stageBounds) => {
        remaining = stageBounds.remainingCents();
      }
    );
    expect(remaining).toBe(Math.min(MARKET_PURSE_CENTS, CAPS.FREE_C));
  });
});

describe("a stage driven to its time budget ends there, and the pass does not", () => {
  it("work that never answers ends at the stage's own budget, not at the pass's ceiling", async () => {
    vi.useFakeTimers();
    const bounds = passBounds();
    const budget = STAGE_BUDGETS.asking_the_twelve;

    const outcome = withStageBudget(
      { stage: "asking_the_twelve", bounds, cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      () => new Promise<string>(() => undefined)
    );
    await vi.advanceTimersByTimeAsync(TIMING.reportTargetS * 1000);

    expect(await outcome).toEqual({ spent: true, reason: "time_ceiling" });
    // The pass's own ceilings never fired: it is the *stage* that ended, so
    // the stages after it still run and the ending is still `complete`.
    expect(bounds.stopNow()).toBeNull();
    expect(budget.seconds * 1000).toBeLessThan(TIMING.reportCeilingS * 1000);
  });

  it("work that answers inside its budget returns what it answered", async () => {
    const outcome = await withStageBudget(
      { stage: "reading_your_market", bounds: passBounds(), cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      async () => "measured"
    );
    expect(outcome).toEqual({ spent: false, value: "measured" });
  });

  it("a stage that has spent its own cents reads as stopped inside the stage while the pass has headroom", async () => {
    const bounds = passBounds();
    const spent = { cents: 0 };
    let insideStage: string | null = null;

    await withStageBudget(
      { stage: "reading_your_market", bounds, cost: fakeCost(() => spent.cents), applies: true, startedAt: new Date() },
      async (stageBounds) => {
        expect(stageBounds.stopNow()).toBeNull();
        spent.cents = STAGE_BUDGETS.reading_your_market.cents;
        insideStage = stageBounds.stopNow();
      }
    );

    expect(insideStage).toBe("spend_ceiling");
    // The pass itself is untouched — its cap is the sum of every stage's.
    expect(bounds.stopNow()).toBeNull();
    expect(bounds.capHit()).toBe(false);
  });

  it("the stage records the pass's bounded ending through its own bounds, never a second channel", async () => {
    // How a stage one that spent its budget reaches the pass's ending: the
    // `Bounds` the work holds, the same door §479's refusal uses.
    const bounds = passBounds();
    await withStageBudget(
      { stage: "reading_your_site", bounds, cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      async (stageBounds) => stageBounds.stageExhausted("spend_ceiling")
    );
    expect(bounds.exhausted()).toBe("spend_ceiling");
  });

  it("a pass with no report deadline gets no per-stage bound at all", async () => {
    vi.useFakeTimers();
    const outcome = withStageBudget(
      { stage: "asking_the_twelve", bounds: passBounds(), cost: fakeCost(() => 0), applies: false, startedAt: new Date() },
      async () => "paid pass"
    );
    await vi.advanceTimersByTimeAsync(STAGE_BUDGETS.asking_the_twelve.seconds * 2000);
    expect(await outcome).toEqual({ spent: false, value: "paid pass" });
  });

  it("the pass's own ceiling still ends a stage, whatever the stage's budget has left", async () => {
    const outcome = await withStageBudget(
      { stage: "asking_the_twelve", bounds: passBounds({ expired: true }), cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      async (stageBounds) => stageBounds.stopNow()
    );
    expect(outcome).toEqual({ spent: false, value: "time_ceiling" });
  });
});

describe("a stage that was abandoned says so to the work still running inside it", () => {
  it("work still in flight is told, so its late answer is not written back", async () => {
    vi.useFakeTimers();
    const written: string[] = [];
    let answer: () => void = () => undefined;

    const outcome = withStageBudget(
      { stage: "asking_the_twelve", bounds: passBounds(), cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      async (_stageBounds, abandoned) => {
        expect(abandoned()).toBe(false);
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        if (!abandoned()) written.push("late answer");
      }
    );

    await vi.advanceTimersByTimeAsync(TIMING.reportTargetS * 1000);
    expect(await outcome).toEqual({ spent: true, reason: "time_ceiling" });

    // The vendor answers after the stage ended. The worker asks before it
    // writes, and keeps its answer out of a `sections` the pass has already
    // scored and stored.
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual([]);
  });

  it("work that answered inside its budget is never told it was abandoned, and leaves no timer behind", async () => {
    vi.useFakeTimers();
    let toldWhileRunning = true;
    const outcome = await withStageBudget(
      { stage: "reading_your_market", bounds: passBounds(), cost: fakeCost(() => 0), applies: true, startedAt: new Date() },
      async (_stageBounds, abandoned) => {
        toldWhileRunning = abandoned();
        return "measured";
      }
    );
    expect(outcome).toEqual({ spent: false, value: "measured" });
    expect(toldWhileRunning).toBe(false);
    // The budget's own timer goes with the stage rather than holding the
    // event loop open for the rest of the budget.
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("issue 607 — a stage the pass's deadline abandoned is told, as one its own budget abandoned is", () => {
  it("work still inside its budget reads `abandoned()` once the pass is abandoned", async () => {
    const pass = { abandoned: false };
    let told: (() => boolean) | null = null;
    let finish: () => void = () => undefined;
    const outcome = withStageBudget(
      {
        stage: "asking_the_twelve",
        bounds: passBounds({ abandoned: () => pass.abandoned }),
        cost: fakeCost(() => 0),
        applies: true,
        startedAt: new Date(),
      },
      (stageBounds, abandoned) => {
        told = abandoned;
        expect(stageBounds.abandoned()).toBe(false);
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      }
    );
    await Promise.resolve();
    expect((told as (() => boolean) | null)?.()).toBe(false);
    pass.abandoned = true;
    expect((told as (() => boolean) | null)?.()).toBe(true);
    finish();
    await outcome;
  });
});
