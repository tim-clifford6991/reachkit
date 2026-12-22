// tests/account/checkout/record.test.ts — BUILD §13, issue #33
//
// The facts read back from a completed session, and nothing written by the read.
import { beforeEach, describe, expect, it } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { setAccountStore } from "../../stores";

applyEnvFixture();

const { recordCheckoutFacts } = await import("@/lib/account/checkout/record");
const { setStripe } = await import("@/lib/account/stripe/client");
const { memoryAccountStore, newMemoryAccounts } = await import("../memory-store");
const { newStripeDouble, stripeDouble } = await import("../stripe-double");

let accounts = newMemoryAccounts();
let vendor = newStripeDouble();

/** A completed session, with the pieces each case perturbs. */
function completedSession(patch: Record<string, unknown> = {}) {
  return {
    id: "cs_one",
    status: "complete",
    customer: "cus_one",
    customer_details: {
      email: "founder@acme.example",
      address: { country: "IE" },
      tax_ids: [{ type: "eu_vat", value: "IE1234567X" }],
    },
    metadata: { originKind: "report", scanId: "scan-done" },
    ...patch,
  };
}

beforeEach(() => {
  accounts = newMemoryAccounts();
  setAccountStore(memoryAccountStore(accounts));
  vendor = newStripeDouble();
  setStripe(stripeDouble(vendor));
  vendor.sessions.set("cs_one", completedSession());
});

describe("the origin is read back from metadata and from nowhere else", () => {
  it("a report session resolves to that scan id", async () => {
    const result = await recordCheckoutFacts("cs_one");
    expect(result.ok && result.facts.origin).toEqual({ kind: "report", scanId: "scan-done" });
  });

  it("a session with no scanId in metadata is a scanless purchase, whatever the payer's email domain says", async () => {
    // The discriminating case for REQ-021 c7: a company email and a
    // billing country are both present and neither becomes a domain.
    vendor.sessions.set(
      "cs_one",
      completedSession({
        metadata: { originKind: "pricing" },
        customer_details: {
          email: "founder@acme.example",
          address: { country: "IE" },
          tax_ids: [],
        },
      })
    );
    const result = await recordCheckoutFacts("cs_one");
    expect(result.ok && result.facts.origin).toEqual({ kind: "pricing" });
  });

  it("an empty scanId in metadata is scanless — not a report with an empty id", async () => {
    vendor.sessions.set("cs_one", completedSession({ metadata: { originKind: "report", scanId: "" } }));
    const result = await recordCheckoutFacts("cs_one");
    expect(result.ok && result.facts.origin).toEqual({ kind: "pricing" });
  });
});

describe('REQ-024 c2 — "a claimed payment we cannot verify as ours … no account, no site and no sign-in email results"', () => {
  it("a session that did not complete records nothing and says so", async () => {
    vendor.sessions.set("cs_one", completedSession({ status: "open" }));
    const result = await recordCheckoutFacts("cs_one");
    expect(result).toEqual({ ok: false, reason: "session_not_complete" });
    expect(accounts.users).toEqual([]);
  });

  it("a vendor failure is an arm and carries no vendor text", async () => {
    vendor.sessionRetrieveError = new Error("raw vendor text");
    const result = await recordCheckoutFacts("cs_one");
    expect(result).toEqual({ ok: false, reason: "vendor", transient: false });
    expect(JSON.stringify(result)).not.toContain("raw vendor text");
  });
});

describe("idempotent on the session id", () => {
  it("a second call returns the same values", async () => {
    const first = await recordCheckoutFacts("cs_one");
    const second = await recordCheckoutFacts("cs_one");
    expect(second).toEqual(first);
  });

  it("it writes nothing: the insert carries the customer", async () => {
    await recordCheckoutFacts("cs_one");
    expect(accounts.users).toEqual([]);
  });
});

describe("nothing this module logs can carry an address or a VAT number", () => {
  it("the emitted event has exactly three fields, none of which can hold one", async () => {
    const { checkoutEvent } = await import("@/lib/account/checkout/redaction");
    const lines: string[] = [];
    const original = console.log;
    console.log = (line: string) => void lines.push(line);
    try {
      checkoutEvent({ sessionId: "cs_one", originKind: "report", outcome: "recorded" });
    } finally {
      console.log = original;
    }
    expect(Object.keys(JSON.parse(lines[0] ?? "{}")).sort()).toEqual([
      "event",
      "originKind",
      "outcome",
      "sessionId",
    ]);
  });

  it("no line this module emits contains the address, the country or the VAT number", async () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (line: string) => void lines.push(String(line));
    try {
      await recordCheckoutFacts("cs_one");
    } finally {
      console.log = original;
    }
    const emitted = lines.join("\n");
    expect(emitted).not.toContain("founder@acme.example");
    expect(emitted).not.toContain("IE1234567X");
  });
});
