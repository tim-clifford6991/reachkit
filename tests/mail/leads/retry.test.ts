// BUILD §4.2 — the 24-hour window, and what is retried inside it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";
import { FIRST_PAGE_RETRY_MINUTES } from "../../../src/lib/config/constants";
import { blankLead, memoryStore, newMemoryState, type MemoryState } from "./memory-store";
import { sendCalls, sendMock, sendOutcome } from "./send-mock";
import { setDraftWriter, setLeadStore, setOfferReader } from "../../stores";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());

const { deliverFirstPage, dueFirstPageDeliveries } = await import(
  "../../../src/lib/mail/leads/giveaway"
);

let state: MemoryState;
let draftCalls: number;

const START = new Date("2026-09-05T00:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function at(offsetMs: number): Date {
  return new Date(START.getTime() + offsetMs);
}

/** A timeout, a 5xx or a rate limit. */
const RETRIABLE = { sent: false, reason: "vendor", retriable: true };

function pendingLead(over: Record<string, unknown> = {}) {
  return blankLead({
    id: "lead-1",
    email: "anna@example.com",
    domain: "acme.com",
    scan_id: "scan-1",
    ...over,
  });
}

beforeEach(() => {
  state = newMemoryState();
  setLeadStore(memoryStore(state));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };
  draftCalls = 0;
  setOfferReader(async () => ({
    read: true,
    page: {
      title: "How Acme compares to Rival",
      pagesFound: 6,
      targetQuery: "acme vs rival",
      volume: { kind: "measured", value: 1900, at: START },
      rival: { kind: "measured", value: "rival.com", at: START },
      format: "comparison_page",
    },
  }));
  setDraftWriter(async () => {
    draftCalls += 1;
    return { written: true, title: "The page", markdown: "# The page\n" };
  });
});

afterEach(() => {
  setLeadStore(null);
  setOfferReader(null);
  setDraftWriter(null);
});

describe('REQ-010 c8 — "what is retried is whichever of the two things they are owed exists"', () => {
  it("a written page is retried, never rewritten — one generateDraft call across every attempt", async () => {
    state.leads = [pendingLead()];
    sendOutcome.next = RETRIABLE;

    for (let attempt = 0; attempt < FIRST_PAGE_RETRY_MINUTES.length + 1; attempt++) {
      await deliverFirstPage("lead-1", at(attempt * MINUTE));
    }

    expect(draftCalls).toBe(1);
    expect(sendCalls.length).toBeGreaterThan(1);
    expect(sendCalls.every((call) => call.kind === "first-page")).toBe(true);
    expect(state.leads[0]?.first_page_state).toBe("written");
  });

  it("a report's failed write is paid for once more and no further, whatever its leads and their notices", async () => {
    const ids = ["lead-1", "lead-2", "lead-3", "lead-4"];
    state.leads = ids.map((id) => pendingLead({ id, email: `${id}@example.com` }));
    setDraftWriter(async () => {
      draftCalls += 1;
      return { written: false, refused: false };
    });
    sendOutcome.next = RETRIABLE;

    await deliverFirstPage("lead-1", at(0));
    expect(sendCalls).toEqual([]);
    for (const minute of [5, 30, 120]) for (const id of ids) await deliverFirstPage(id, at(minute * MINUTE));

    expect(draftCalls).toBe(2);
    expect(new Set(sendCalls.map((call) => call.kind))).toEqual(new Set(["first-page-unavailable"]));
    expect(new Set(sendCalls.map((call) => call.to)).size).toBe(4);
  });
});

describe("lead/first-page — a duplicate run", () => {
  it("two runs for one lead, then the tick, send one mail", async () => {
    const { leadFirstPage } = await import("../../../src/jobs/lead-first-page");
    state.leads = [pendingLead()];
    for (const now of [at(0), at(MINUTE)]) await leadFirstPage.run({ data: { leadId: "lead-1" }, now });
    await expect(dueFirstPageDeliveries(at(HOUR))).resolves.toEqual([]);
    expect(sendCalls.map((call) => call.kind)).toEqual(["first-page"]);
  });
});
