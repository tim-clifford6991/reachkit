// tests/account/checkout/price-check.test.ts — BUILD §13
//
// ADR-052 point 3's check, now run by the production build (`scripts/check-price.mjs`). The build cases drive the script's
// own `report` over the real check against the vendor double, so what is asserted is the exit code a build obeys.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { setStripe } from "../../stores";

applyEnvFixture();

const { checkPriceForBuild } = await import("@/lib/account/checkout/build-check");
const { PRICE_OBJECT_SPEC } = await import("@/lib/account/checkout/price-object");
const { newStripeDouble, stripeDouble } = await import("../stripe-double");
const { report } = (await import("../../../scripts/check-price.mjs")) as {
  report: (result: { outcome: string; reason?: string; message?: string }) => number;
};

const SCRIPT = path.resolve(__dirname, "../../../scripts/check-price.mjs");

let vendor = newStripeDouble();
let out: string[] = [];

const matching = {
  unit_amount: PRICE_OBJECT_SPEC.unit_amount,
  currency: PRICE_OBJECT_SPEC.currency,
  recurring: { interval: PRICE_OBJECT_SPEC.recurring.interval },
  tax_behavior: PRICE_OBJECT_SPEC.tax_behavior,
};

beforeEach(() => {
  vendor = newStripeDouble();
  setStripe(stripeDouble(vendor));
  out = [];
  vi.spyOn(console, "log").mockImplementation((line: unknown) => void out.push(String(line)));
  vi.spyOn(console, "error").mockImplementation((line: unknown) => void out.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  setStripe(null);
});

/** What the build is told and whether it goes on: the exit code and every line it printed. */
async function build(at?: Date): Promise<{ code: number; lines: string[] }> {
  const code = report(await checkPriceForBuild(at));
  return { code, lines: out };
}

describe("the production build refuses a crossed price", () => {
  it("a price that matches the spec lets the build go on, and says so in one line", async () => {
    vendor.price = { ...matching };
    expect(await build()).toEqual({ code: 0, lines: ['{"event":"price_check","outcome":"checked"}'] });
  });

  it.each([
    ["unit_amount", { unit_amount: 100 }],
    ["currency", { currency: "usd" }],
    ["recurring.interval", { recurring: { interval: "year" } }],
    ["tax_behavior", { tax_behavior: "exclusive" }],
  ] as const)("a price whose %s differs fails the build, naming the field", async (field, wrong) => {
    vendor.price = { ...matching, ...wrong };
    const { code, lines } = await build();
    expect(code).toBe(1);
    expect(JSON.parse(lines[0] ?? "")).toEqual({ event: "price_check", outcome: "refused", reason: "PriceObjectMismatch" });
    expect(lines[1]).toContain(field);
  });

  it("the mismatch says what was expected and what was found", async () => {
    vendor.price = { ...matching, unit_amount: 100 };
    const { lines } = await build();
    expect(lines[1]).toContain(String(PRICE_OBJECT_SPEC.unit_amount));
    expect(lines[1]).toContain("100");
  });

  it("a price the vendor says does not exist fails the build, naming the key's mode and never the key", async () => {
    vendor.price = null;
    const { code, lines } = await build();
    expect(code).toBe(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ outcome: "refused", reason: "PriceObjectUnknown" });
    expect(lines[1]).toMatch(/does not exist/);
    expect(lines.join("\n")).not.toContain("sk_fixture");
  });

  it("never prints the price id", async () => {
    vendor.price = { ...matching, currency: "usd" };
    expect((await build()).lines.join("\n")).not.toContain("price_fixture");
  });
});

describe("in the launch the production build refuses a wrong coupon", () => {
  const LAUNCH = new Date("2026-12-31T23:59:59Z");
  const STANDING = new Date("2027-01-01T00:00:00Z");
  const right = { amount_off: 3000, currency: "eur", duration: "forever", valid: true };

  beforeEach(() => void (vendor.price = { ...matching }));

  it("a right coupon lets the build go on", async () => {
    vendor.coupon = right;
    expect(await build(LAUNCH)).toEqual({ code: 0, lines: ['{"event":"price_check","outcome":"checked"}'] });
  });

  it.each([
    ["does not exist", null],
    ["valid", { ...right, valid: false }],
    ["amount_off", { ...right, amount_off: 2000 }],
    ["currency", { ...right, currency: "usd" }],
    ["duration", { ...right, duration: "once" }],
  ])("a coupon wrong at %s fails the build in the launch and not after it", async (fault, coupon) => {
    vendor.coupon = coupon;
    expect((await build(STANDING)).code).toBe(0);
    out = [];
    const { code, lines } = await build(LAUNCH);
    expect(code).toBe(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ outcome: "refused", reason: "LaunchCouponWrong" });
    expect(lines[1]).toContain(fault);
  });

  it("a coupon that could not be read is unchecked, and the build goes on", async () => {
    vendor.couponError = new Error("socket hang up");
    expect(await build(LAUNCH)).toEqual({ code: 0, lines: ['{"event":"price_check","outcome":"unchecked","reason":"Error"}'] });
  });
});

describe("a vendor that could not be read establishes nothing, and the build goes on", () => {
  it("logs unchecked with the error's class, and no vendor payload", async () => {
    vendor.priceError = new Error("Invalid API Key provided: sk_live_verysecret");
    const { code, lines } = await build();
    expect(code).toBe(0);
    expect(lines).toEqual(['{"event":"price_check","outcome":"unchecked","reason":"Error"}']);
  });
});

describe("the script npm runs before `next build`", () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, [SCRIPT], {
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NODE_ENV: "test", ...env },
      encoding: "utf8",
    });

  it("skips outside Vercel's build, where there is no deployment's price to check", () => {
    const result = run({});
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('{"event":"price_check","outcome":"skipped","reason":"not-vercel"}');
  });

  it("on Vercel it loads the check; bindings that do not parse are unchecked, and nothing secret is printed", () => {
    const result = run({ VERCEL: "1", STRIPE_SECRET_KEY: "sk_live_verysecret" });
    expect(result.status).toBe(0);
    expect(result.stderr.trim()).toBe('{"event":"price_check","outcome":"unchecked","reason":"Error"}');
    expect(result.stdout + result.stderr).not.toContain("verysecret");
  }, 20_000);
});
