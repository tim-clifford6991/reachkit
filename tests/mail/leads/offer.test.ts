// BUILD §4.2 — what is on offer, and the arm where nothing is.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyEnvFixture } from "../env-fixture";
import { memoryStore, newMemoryState, type MemoryState } from "./memory-store";
import { defaultReport } from "../../opportunities/fixtures";

applyEnvFixture();

const { firstPageOffer, readFirstPageOffer } = await import("../../../src/lib/mail/leads/offer");
const { setLeadStore } = await import("../../../src/lib/mail/leads/store");
const { registerOfferReader } = await import("../../../src/lib/mail/leads/ports");

let state: MemoryState;

const MEASURED_AT = new Date("2026-09-01T00:00:00.000Z");

/** A stored report blob, as the scan writes it to jsonb, carrying the one
 *  proposal the pass derived. */
function storeReport(scanId: string, freePage: Record<string, unknown> | null): void {
  const report = defaultReport();
  const blob = {
    ...report,
    scanId,
    verdict: { ...report.verdict, measuredAt: MEASURED_AT },
    freePage:
      freePage === null
        ? null
        : {
            opportunityId: `${scanId}:acme-vs-rival`,
            title: { source: "model", text: "How Acme compares to Rival for onboarding" },
            slug: { source: "model", text: "acme-vs-rival" },
            target: { keyword: "acme vs rival", volume: 1900 },
            beats: "rival.com",
            format: "comparison_page",
            totalPages: 2,
            ...freePage,
          },
  };
  state.reports.set(scanId, JSON.parse(JSON.stringify(blob)));
}

beforeEach(() => {
  state = newMemoryState();
  setLeadStore(memoryStore(state));
  registerOfferReader(null);
});

afterEach(() => {
  setLeadStore(null);
  registerOfferReader(null);
});

describe('REQ-010 c6 — "then it states in writing that no page is offered for this domain and shows no control to have one emailed; no page is invented to fill the slot"', () => {
  it("a scan with no qualifying opportunity returns { offered: false } and no other field", async () => {
    storeReport("scan-1", null);

    const offer = await firstPageOffer("scan-1");
    expect(offer).toEqual({ offered: false });
    // A surface cannot render a card from this arm: there is no title on it
    // to render, which is what makes "no card" the only possible rendering.
    expect(Object.keys(offer)).toEqual(["offered"]);
  });

  it("no page is invented: with no opportunities, nothing about the offer is fabricated", async () => {
    const offer = await firstPageOffer("scan-never-seen");
    expect(offer).toEqual({ offered: false });
  });
});

describe("a scan whose offer could not be read is not a scan with no offer", () => {
  it("readFirstPageOffer keeps the two apart, so the giveaway never tells a founder their scan found nothing", async () => {
    state.failReportRead = true;
    await expect(readFirstPageOffer("scan-1")).resolves.toEqual({ read: false });
  });

  it("the card, which has nothing honest to show either way, renders no offer", async () => {
    state.failReportRead = true;
    await expect(firstPageOffer("scan-1")).resolves.toEqual({ offered: false });
  });
});

describe('REQ-010 c5 — "when they use the report, then every other part of it remains fully readable"', () => {
  it("firstPageOffer reads the report and writes nothing, and takes no lead id", async () => {
    storeReport("scan-1", {});

    await firstPageOffer("scan-1");
    // Nothing about a lead was created, read or required to produce the
    // offer: this module's half of "the rest of the report is never held
    // back to force the trade".
    expect(state.leads).toEqual([]);
    expect(firstPageOffer.length).toBe(1);
  });
});

describe("the ranking is the opportunity engine's, and this module holds none of its own", () => {
  it("a registered reader replaces the default projection wholesale", async () => {
    registerOfferReader(async () => ({
      read: true,
      page: {
        title: "from the engine",
        pagesFound: 9,
        targetQuery: "q",
        volume: { kind: "unmeasured", reason: "not_attempted", at: new Date(0) },
        rival: { kind: "unmeasured", reason: "not_attempted", at: new Date(0) },
        format: "answer_page",
      },
    }));

    const offer = await firstPageOffer("scan-1");
    if (!offer.offered) throw new Error("expected an offer");
    expect(offer.title).toBe("from the engine");
    expect(offer.pagesFound).toBe(9);
  });

  it("a stored blob this build cannot read is unreadable, never 'no page'", async () => {
    state.reports.set("scan-1", { version: -1 });
    await expect(readFirstPageOffer("scan-1")).resolves.toEqual({ read: false });
  });
});
