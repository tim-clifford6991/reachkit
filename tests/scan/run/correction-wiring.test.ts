// tests/scan/run/correction-wiring.test.ts — issue #25.
//
// The one seam between the market correction and the pipeline. The
// correction route refuses with `scanning_unavailable` when no runner is
// registered — a true refusal only while no pipeline is reachable. Nothing
// in `correction.ts` reaches into `run.ts` (that would be a cycle), so the
// registration is a module-load side effect, and a side effect nobody
// triggers is a refusal that lies. This suite is the check that it is
// triggered: on the pipeline's own module, and on the route that reads it.
import { describe, expect, it, vi } from "vitest";
import { fakeDb, type DbQuery } from "./harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

describe("the pipeline registers itself as the correction runner", () => {
  it("is registered by loading `run.ts`", async () => {
    const { correctionRunner } = await import("../../../src/lib/scan/correction");
    expect(correctionRunner()).toBeNull();

    await import("../../../src/lib/scan/run");
    expect(typeof correctionRunner()).toBe("function");
  }, 30_000);

  it("the correction route's own module graph loads it", async () => {
    vi.resetModules();
    const { correctionRunner } = await import("../../../src/lib/scan/correction");
    expect(correctionRunner()).toBeNull();

    await import("../../../src/app/api/report/[domain]/correct/route");
    expect(typeof correctionRunner()).toBe("function");
  });
});

describe("a correction while the domain is being scanned is refused, and its one correction stays unused", () => {
  async function submit(scanning: boolean): Promise<{ status: number; body: unknown; states: unknown[] }> {
    db.reset();
    db.answer = (q: DbQuery) => {
      const f = new Map(q.filters);
      if (q.verb === "update") return [{ id: "report-scan", domain: "example.com" }];
      if (f.get("is_current") === true) return [{ id: "report-scan", created_at: new Date().toISOString(), correction_state: "none", report: {} }];
      return scanning && f.get("status") === "running" && f.has("domain") ? [{ id: "running-scan", created_at: new Date().toISOString() }] : [];
    };
    db.insertErrors.set("scans", { code: "23505", message: "duplicate key value" });
    const { POST } = await import("../../../src/app/api/report/[domain]/correct/route");
    const request = new Request("https://app.example.com/api/report/example.com/correct", { method: "POST", body: JSON.stringify({ category: "bakery" }) });
    const response = await POST(request, { params: Promise.resolve({ domain: "example.com" }) });
    const states = db.queries.filter((q) => q.verb === "update").map((q) => q.values?.correction_state);
    return { status: response.status, body: await response.json(), states };
  }

  it("a scan already running: refused before the state moves", async () => {
    expect(await submit(true)).toEqual({ status: 409, body: { ok: false, refused: "scan_running" }, states: [] });
  });

  it("a scan that claims the domain between the check and the rerun's row: the state goes back", async () => {
    expect(await submit(false)).toEqual({ status: 409, body: { ok: false, refused: "scan_running" }, states: ["running", "none"] });
  });
});

describe("Scan This Part Again counts against the visitor's free bounds, one at a time", () => {
  async function press(held: { running?: true; networkFull?: true }): Promise<{ status: number; body: unknown; claims: DbQuery[]; network: string }> {
    const { assembleReport } = await import("../../../src/lib/scan/store");
    const { fullSections } = await import("../report/fixtures");
    const report = assembleReport(fullSections({ stoppedReason: "time_ceiling", aiAnswers: null, freePage: null }));
    const row = { id: "other-scan", domain: "example.com", created_at: new Date().toISOString() };
    db.reset();
    db.answer = (q: DbQuery) => {
      const f = new Map(q.filters);
      if (q.table !== "scans" || q.verb !== "select") return [];
      if (f.get("is_current") === true) return [{ id: "report-scan", cost_cents: 4, report }];
      if (f.has("network_hash") && f.has("created_at")) return held.networkFull ? Array.from({ length: 20 }, () => row) : [];
      return held.running && f.get("domain") === "example.com" && f.get("status") === "running" ? [row] : [];
    };
    // Every claim loses, so an accepted press shows its row and starts no pass.
    db.insertErrors.set("scans", { code: "23505", message: "duplicate key value" });
    const { POST } = await import("../../../src/app/api/report/[domain]/retry/route");
    const { networkKeyOf } = await import("../../../src/lib/scan/admission");
    const request = new Request("https://app.example.com/api/report/example.com/retry", { method: "POST", body: JSON.stringify({ part: "ai_answers" }) });
    const response = await POST(request, { params: Promise.resolve({ domain: "example.com" }) });
    const claims = db.queries.filter((q) => q.verb === "insert" && q.table === "scans");
    return { status: response.status, body: await response.json(), claims, network: networkKeyOf(request.headers) };
  }

  it("a second press while the domain is being measured claims nothing", async () => {
    expect(await press({ running: true })).toMatchObject({ status: 409, body: { ok: false, refused: "scan_running" }, claims: [] });
  });

  it("a network at its bound claims nothing", async () => {
    expect(await press({ networkFull: true })).toMatchObject({ status: 429, body: { ok: false, refused: "limited" }, claims: [] });
  });

  it("two presses at once: the row carries the network, and the one that loses the claim is refused", async () => {
    const { status, body, claims, network } = await press({});
    expect({ status, body }).toEqual({ status: 409, body: { ok: false, refused: "scan_running" } });
    expect(claims.map((q) => q.values?.network_hash)).toEqual([network]);
  });
});
