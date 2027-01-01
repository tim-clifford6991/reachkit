// tests/account/checkout/params.test.ts — BUILD §13, issue #33
//
// What checkout asks, field by field, each field its own case — so that
// removing one guarantee fails one test and names it. The last case is the
// one that matters most: the object has *exactly* these keys, so a field
// added to checkout fails here until somebody says what it asks the buyer
// for.
import { describe, expect, it } from "vitest";
import { applyEnvFixture, ENV_FIXTURE } from "../../mail/env-fixture";

applyEnvFixture();

const { checkoutParams } = await import("@/lib/account/checkout/params");
const { PRICE_CURRENCY } = await import("@/lib/config/constants");

const params = checkoutParams(new Date("2026-12-10T12:00:00Z"));

describe('REQ-022 c2/c3 — "€49 is charged again, with no per-page, per-scan, per-competitor or any other usage-based amount added to it" and "there is exactly one" plan', () => {
  it("mode is subscription", () => {
    expect(params.mode).toBe("subscription");
  });

  it("exactly one line item, quantity 1 — no metered item, no second plan", () => {
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0].quantity).toBe(1);
  });

  it("sells the list Price with exactly the launch coupon through 15 Jan 23:59:59 UTC, and with no discount key from 16 Jan 00:00:00", () => {
    for (const at of ["2026-12-10T12:00:00Z", "2027-01-15T23:59:59.999Z"]) {
      expect(checkoutParams(new Date(at))).toMatchObject({ line_items: [{ price: ENV_FIXTURE.STRIPE_LIST_PRICE_ID }], discounts: [{ coupon: "launch-offer" }] });
    }
    for (const at of ["2027-01-16T00:00:00.000Z", "2027-01-20T00:00:00.000Z"]) {
      expect(checkoutParams(new Date(at)).line_items[0].price).toBe(ENV_FIXTURE.STRIPE_LIST_PRICE_ID);
      expect(checkoutParams(new Date(at))).not.toHaveProperty("discounts");
    }
  });

  it("the checkout we open for a business with no website adds €29 a month for the site, and the public one never does", () => {
    for (const at of ["2026-12-10T12:00:00Z", "2027-01-16T00:00:00Z"]) {
      const site = checkoutParams(new Date(at), false, "main", null, true), pub = checkoutParams(new Date(at));
      expect(site.line_items).toEqual([...pub.line_items, { price_data: expect.objectContaining({ currency: "eur", unit_amount: 2900, recurring: { interval: "month" }, tax_behavior: "inclusive" }), quantity: 1 }]);
      expect({ ...site, line_items: 0, custom_text: 0 }).toEqual({ ...pub, line_items: 0, custom_text: 0 });
    }
  });

  it("no promotion-code field — a typed code is a second price, and Stripe refuses the key beside `discounts`", () => {
    expect(params).not.toHaveProperty("allow_promotion_codes");
  });
});

describe('REQ-022 c4 — "it is €49 in euro — the same amount and the same currency wherever they are, never converted to a local one — with no tax amount added to it or taken from it"', () => {
  it("currency is the pin, never a per-buyer choice", () => {
    expect(params.currency).toBe(PRICE_CURRENCY);
  });

  it("automatic_tax is disabled (DECISIONS 2026-08-28, ADR-052)", () => {
    expect(params.automatic_tax.enabled).toBe(false);
  });
});

describe("checkout asks for the card details and the email, and nothing else is required", () => {
  it("the billing address is asked only where Stripe needs it", () => {
    expect(params.billing_address_collection).toBe("auto");
  });

  it("no tax ID field, so no 'purchasing as a business' tick", () => {
    expect(params.tax_id_collection.enabled).toBe(false);
  });

  it("no country allow-list or block-list exists on this object", () => {
    // REQ-022 c5's second half: "no country they give refuses them the
    // purchase". A restriction would have to be a field here, and there is
    // no field here that is not asserted above.
    const source = JSON.stringify(params);
    expect(source).not.toMatch(/allowed_countries|blocked_countries|shipping_address_collection/);
  });
});

describe('REQ-020 c6 — "their company, their role, and what they mean to use the product for are asked nowhere before the payment completes"', () => {
  it("custom_fields is empty — the one place a questionnaire could be added", () => {
    expect(params.custom_fields).toEqual([]);
  });

  it("phone_number_collection is disabled", () => {
    expect(params.phone_number_collection.enabled).toBe(false);
  });

  it("customer_creation is not sent at all — Stripe refuses it outside payment mode", () => {
    // Issue #624: the live vendor answered "`customer_creation` can only be
    // used in `payment` mode" to every subscription session carrying it, so
    // no checkout ever opened. Subscription mode creates the customer anyway.
    expect(params).not.toHaveProperty("customer_creation");
  });

  it("the object has exactly the declared keys, and the launch only adds `discounts` — an added field fails here", () => {
    const keys = ["automatic_tax", "billing_address_collection", "currency", "custom_fields", "custom_text", "line_items", "mode", "phone_number_collection", "tax_id_collection"];
    expect(Object.keys(checkoutParams(new Date("2027-01-16T00:00:00Z"))).sort()).toEqual(keys);
    expect(Object.keys(params).sort()).toEqual([...keys, "discounts"].sort());
  });
});

describe("the object is frozen, and re-derived per call rather than shared", () => {
  it("is frozen", () => {
    expect(Object.isFrozen(params)).toBe(true);
  });

  it("two calls are equal — one derivation, so both surfaces ask the same thing", () => {
    expect(checkoutParams(new Date("2026-12-10T12:00:00Z"))).toEqual(checkoutParams(new Date("2026-12-10T12:00:00Z")));
  });
});
