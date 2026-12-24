// tests/market/coherence/state.test.ts
//
// WO-081 test plan, quoted from REQ-094 in the work order's own
// `## Test plan` table, plus totality, table-fidelity, union-shape,
// purity and discrimination tests it names.
//
// Risk: high — seam: a state machine that publishes. `correction_state` is
// read back into the report's one notice, and this machine's refusals —
// `already_used`, `already_running` — are what a customer is told when a
// correction is declined; REQ-094 criterion 5 binds each outcome to a
// different written line. A totality or refusal test that survives
// deletion lets one submission be accepted twice, or a decline be reported
// under the wrong line — doctrine 0.13.2, mutation-tested.
import { describe, expect, it } from "vitest";
import {
  nextCorrectionState,
  type CorrectionEvent,
  type CorrectionState,
} from "../../../src/lib/market/coherence/state.ts";

const ALL_STATES: readonly CorrectionState[] = [
  "none",
  "running",
  "failed_once",
  "running_retry",
  "used",
  "exhausted",
];

const ALL_EVENTS: readonly CorrectionEvent[] = [
  "submitted",
  "refused_before_run",
  "produced_report",
  "produced_no_report",
];

/**
 * The 24-row table transcribed from BP-028's `## Public interface` comment
 * block, verbatim. `state/matches-the-declared-table` asserts every row of
 * it; nothing here is re-derived.
 */
const TABLE: Record<
  CorrectionState,
  Record<CorrectionEvent, { next: CorrectionState } | { refused: "already_running" | "already_used" }>
> = {
  none: {
    submitted: { next: "running" },
    refused_before_run: { next: "none" },
    produced_report: { next: "none" },
    produced_no_report: { next: "none" },
  },
  running: {
    submitted: { refused: "already_running" },
    refused_before_run: { next: "running" },
    produced_report: { next: "used" },
    produced_no_report: { next: "failed_once" },
  },
  failed_once: {
    submitted: { next: "running_retry" },
    refused_before_run: { next: "failed_once" },
    produced_report: { next: "failed_once" },
    produced_no_report: { next: "failed_once" },
  },
  running_retry: {
    submitted: { refused: "already_running" },
    refused_before_run: { next: "running_retry" },
    produced_report: { next: "used" },
    produced_no_report: { next: "exhausted" },
  },
  used: {
    submitted: { refused: "already_used" },
    refused_before_run: { next: "used" },
    produced_report: { next: "used" },
    produced_no_report: { next: "used" },
  },
  exhausted: {
    submitted: { refused: "already_used" },
    refused_before_run: { next: "exhausted" },
    produced_report: { next: "exhausted" },
    produced_no_report: { next: "exhausted" },
  },
};

describe("state/matches-the-declared-table", () => {
  it("all 24 pairs match BP-028's transcribed table row for row", () => {
    for (const current of ALL_STATES) {
      for (const event of ALL_EVENTS) {
        expect(nextCorrectionState({ current, event })).toEqual(TABLE[current][event]);
      }
    }
  });
});
