// tests/app/stripe/webhook.test.ts — BUILD §13, issue #33
//
// The one adapter in this repository whose whole correctness is that it
// does nothing. Two properties, and both are the kind that pass every unit
// test and fail every live webhook if broken:
//
//   1. It verifies nothing and decides nothing. A route that checked the
//      signature "as well" makes the real check look optional and puts a
//      security decision in an adapter.
//   2. The bytes handed over are the bytes received. A signature is
//      computed over bytes; a JSON round-trip anywhere in the route turns
//      every valid webhook into an invalid one, invisibly, because every
//      test that stubs the verifier still passes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";

applyEnvFixture();

const handled: { rawBody: Buffer | null; signature: string | null; mode?: string; calls: number } = {
  rawBody: null,
  signature: null,
  calls: 0,
};

vi.mock("@/lib/account/provisioning/webhook", () => ({
  handleStripeWebhook: async (rawBody: Buffer, signature: string, mode?: string) => {
    handled.mode = mode;
    handled.rawBody = rawBody;
    handled.signature = signature;
    handled.calls += 1;
    return signature === "t_good"
      ? { handled: true, event: "checkout.session.completed", route: "provision" }
      : { handled: false, reason: "signature" };
  },
}));

const { POST } = await import("@/app/api/stripe/webhook/route");
const { POST: testPOST } = await import("@/app/api/stripe/test-webhook/route");

beforeEach(() => {
  handled.rawBody = null;
  handled.signature = null;
  handled.calls = 0;
});

function request(body: Buffer, signature?: string): Request {
  return new Request("https://reachkit.example/api/stripe/webhook", {
    method: "POST",
    body: new Uint8Array(body),
    headers: signature === undefined ? {} : { "stripe-signature": signature },
  });
}

describe("stripe-webhook/body — the bytes handed over are the bytes received", () => {
  it("a body with a multi-byte character, a CRLF and trailing whitespace arrives byte-identical", async () => {
    const raw = Buffer.from('{"type":"x","note":"é\r\n"} ', "utf8");
    await POST(request(raw, "t_good"), undefined);
    expect(Buffer.isBuffer(handled.rawBody)).toBe(true);
    expect(Buffer.compare(handled.rawBody as Buffer, raw)).toBe(0);
  });
});

describe("stripe-webhook/verification — this route verifies nothing and decides nothing", () => {
  it("a forged signature reaches the seam unchanged — the route makes no judgement of its own", async () => {
    const raw = Buffer.from('{"type":"x"}', "utf8");
    await POST(request(raw, "t_forged"), undefined);
    expect(handled.calls).toBe(1);
    expect(handled.signature).toBe("t_forged");
    expect(Buffer.compare(handled.rawBody as Buffer, raw)).toBe(0);
  });

  it("a missing signature header is passed on as an empty string, not refused here", async () => {
    await POST(request(Buffer.from("{}", "utf8")), undefined);
    expect(handled.calls).toBe(1);
    expect(handled.signature).toBe("");
  });
});

it("each address is one Stripe mode's, whatever the request says", async () => {
  await POST(request(Buffer.from('{"livemode":false}'), "t_good"), undefined);
  expect(handled.mode).toBeUndefined();
  expect((await testPOST(request(Buffer.from('{"livemode":true}'), "t_bad"), undefined)).status).toBe(400);
  expect(handled.mode).toBe("test");
});

describe("the two arms, and nothing in either body", () => {
  it("handled: true is 200 with no body", async () => {
    const response = await POST(request(Buffer.from("{}", "utf8"), "t_good"), undefined);
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("");
  });

  it("handled: false is 400 with no body — no event, no reason, no vendor text", async () => {
    const response = await POST(request(Buffer.from("{}", "utf8"), "t_bad"), undefined);
    expect(response.status).toBe(400);
    await expect(response.text()).resolves.toBe("");
  });
});
