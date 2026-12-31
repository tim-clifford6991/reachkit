// The free page's one switch, turned on: no visitor starts a free scan or buys a report again.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore, newMemoryState } from "../mail/leads/memory-store";
import { applyEnvFixture } from "../mail/env-fixture";
import { setLeadStore } from "../stores";

applyEnvFixture();
const claimed = vi.hoisted(() => ({ scans: vi.fn(), reruns: vi.fn() }));
vi.mock("@/lib/config/constants", async (original) => {
  const real = await original<typeof import("@/lib/config/constants")>();
  return { ...real, FREE_PAGE: { ...real.FREE_PAGE, open: true } };
});
vi.mock("@/lib/scan/admission", async (original) => ({ ...(await original<object>()), claimFreeScanSlot: claimed.scans }));
vi.mock("@/lib/scan/run", () => ({}));
vi.mock("@/lib/scan/retry", async (original) => ({ ...(await original<object>()), readRetryFacts: async () => ({ scanId: "s" }), retryOffer: () => ({ offered: true }), retryRunner: () => claimed.reruns }));
vi.mock("@/lib/market/coherence/offer", () => ({ correctionOffer: () => ({ offered: true, as: "first" }) }));
vi.mock("@/lib/scan/correction", () => ({
  readCorrectionFacts: async () => ({ scanId: "s", correctionState: "none" }),
  correctionRunner: () => claimed.reruns,
  advanceCorrectionState: claimed.reruns,
  freeCorrectionLeftRunning: claimed.reruns,
}));

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe("no visitor starts a free scan", () => {
  it("a scan press, from a page or a tab opened before, leads to the free page with the website kept", async () => {
    const { POST } = await import("@/app/api/scan/route");
    const url = "https://reachkit.example/api/scan";
    const answer = await POST(new Request(url, json({ value: "Bakery.example", smoke: true, rescan: "incomplete" })));
    expect(await answer.json()).toEqual({ ok: true, location: "/first-page?website=Bakery.example" });
    // Cut in the middle of an emoji.
    expect((await POST(new Request(url, json({ value: `${"a".repeat(299)}\u{1F370}` })))).status).toBe(200);
    const form = await POST(new Request(url, { method: "POST", body: new URLSearchParams({ value: "bakery.example" }) }));
    expect([form.status, form.headers.get("location")]).toEqual([303, "https://reachkit.example/first-page?website=bakery.example"]);
    expect(claimed.scans).not.toHaveBeenCalled();
  });

  it("a report is not measured again, whole, in part or for another market", async () => {
    const params = { params: Promise.resolve({ domain: "bakery.com" }) };
    const [retry, correct] = await Promise.all([import("@/app/api/report/[domain]/retry/route"), import("@/app/api/report/[domain]/correct/route")]);
    const answers = [
      await retry.POST(new Request("https://reachkit.example/r", json({ part: "ai_answers" })), params),
      await correct.POST(new Request("https://reachkit.example/c", json({ category: "bakeries" })), params),
    ];
    for (const answer of answers) expect(await answer.json()).toEqual({ ok: false, refused: "scanning_unavailable" });
    expect(claimed.reruns).not.toHaveBeenCalled();
  });

  it("a report takes no address for a page of its own", async () => {
    const state = newMemoryState();
    state.scans.set("scan-1", "bakery.example");
    setLeadStore(memoryStore(state));
    const { captureLead } = await import("@/lib/mail/leads/capture");
    expect(await captureLead({ scanId: "scan-1", email: "anna@bakery.example", network: "n" as never })).toEqual({ captured: false, reason: "unavailable" });
    setLeadStore(null);
  });
});
