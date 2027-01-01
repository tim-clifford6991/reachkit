// tests/account/stripe-double.ts — the vendor the payment suites drive.
//
// It is cast to the SDK's type in one place and records what the assertions are about. `chargesCreated` must stay zero on every
// second payment: a counter no code path increments is the only way to see that no second charge was made.
import Stripe from "stripe";

export interface StripeDoubleState {
  price: Record<string, unknown> | null;
  /** The Price behind the fixture's `STRIPE_LIST_PRICE_ID`; it matches its spec unless a case breaks it. */
  listPrice: Record<string, unknown> | null;
  priceError: Error | null;
  /** `null` is a coupon Stripe says does not exist. */
  coupon: Record<string, unknown> | null;
  couponError: Error | null;
  sessions: Map<string, Record<string, unknown>>;
  sessionCreateError: Error | null;
  sessionRetrieveError: Error | null;
  listed: Record<string, unknown>[];
  listError: Error | null;
  verifies: boolean;
  event: Record<string, unknown> | null;
  created: Record<string, unknown>[];
  cancelled: string[];
  /** Set to make `subscriptions.cancel` throw — the vendor-refuses arm of
   *  REQ-079 c6's immediate end. */
  cancelError: Error | null;
  chargesCreated: number;
  pricesCreated: Record<string, unknown>[];
  nextSessionId: number;
  sessionPrefix: string;
  // ── Subscriptions and the billing portal (issue #34)
  subscriptions: Map<string, Record<string, unknown>>;
  subscriptionRetrieveError: Error | null;
  subscriptionListError: Error | null;
  subscriptionUpdateError: Error | null;
  /** Every `subscriptions.update` this double saw, in order. The
   *  `cancel_at_period_end` assertions read it. */
  subscriptionUpdates: { id: string; params: Record<string, unknown> }[];
  portalConfigurations: Record<string, unknown>[];
  customerUpdates: unknown[][];
  portalSessions: Record<string, unknown>[];
  portalError: Error | null;
  /** Every `refunds.create` call; nothing in billing may make one. */
  refundsCreated: { params: Record<string, unknown>; idempotencyKey: string | undefined }[];
  /** The subscription each payment intent's invoice paid for, as `invoicePayments.list` reads it. */
  paidFor: Map<string, string>;
  /** The end of the period that intent's invoice bought; now where a case names none. */
  paidTo: Map<string, Date>;
  /** The payment intents that paid for a name's year, which no subscription holds. */
  nameYears: Set<string>;
  invoicePaymentsError: Error | null;
  invoiceListError: Error | null;
  /** Each subscription's paid invoices, newest first, as `invoices.list` reads them. */
  paidInvoices: Map<string, Record<string, unknown>[]>;
  /** Each subscription's open invoice ids; voiding one takes it out. */
  openInvoices: Map<string, string[]>;
}

export function newStripeDouble(): StripeDoubleState {
  return {
    price: null,
    listPrice: { unit_amount: 7900, currency: "eur", recurring: { interval: "month" }, tax_behavior: "inclusive" },
    priceError: null,
    coupon: { amount_off: 3000, currency: "eur", duration: "forever", valid: true },
    couponError: null,
    sessions: new Map(),
    sessionCreateError: null,
    sessionRetrieveError: null,
    listed: [],
    listError: null,
    verifies: false,
    event: null,
    created: [],
    cancelled: [],
    cancelError: null,
    chargesCreated: 0,
    pricesCreated: [],
    nextSessionId: 1,
    sessionPrefix: "cs_created_",
    subscriptions: new Map(),
    subscriptionRetrieveError: null,
    subscriptionListError: null,
    subscriptionUpdateError: null,
    subscriptionUpdates: [],
    portalConfigurations: [],
    customerUpdates: [],
    portalSessions: [],
    portalError: null,
    refundsCreated: [],
    paidFor: new Map([["pi_ch_1", "sub_1"]]),
    paidTo: new Map(),
    nameYears: new Set(),
    invoicePaymentsError: null,
    invoiceListError: null,
    paidInvoices: new Map(),
    openInvoices: new Map(),
  };
}

/** One paid invoice, in the shape `invoices.list` with `data.payments`
 *  expanded returns it. */
export function paidInvoiceDouble(a: {
  id: string;
  customer: string;
  paidAt: Date;
  amount?: number;
  /** A renewal: `subscription_cycle`, with the period it closes. */
  renews?: { from: Date; to: Date };
}): Record<string, unknown> {
  const paidAt = Math.floor(a.paidAt.getTime() / 1000);
  const seconds = (at: Date): number => Math.floor(at.getTime() / 1000);
  return {
    id: a.id,
    customer: a.customer,
    status: "paid",
    amount_paid: a.amount ?? 4900,
    currency: "eur",
    created: paidAt,
    billing_reason: a.renews === undefined ? "subscription_create" : "subscription_cycle",
    period_start: a.renews === undefined ? paidAt : seconds(a.renews.from),
    period_end: a.renews === undefined ? paidAt : seconds(a.renews.to),
    status_transitions: { paid_at: paidAt },
    payments: {
      data: [{ status: "paid", payment: { type: "payment_intent", payment_intent: `pi_${a.id}` } }],
    },
  };
}

/** An invoice's lines, whose period says what month it bought. */
export const invoiceLines = (paidTo: Date) => ({ data: [{ period: { end: paidTo.getTime() / 1000 } }] });

/** One subscription, in the shape the SDK returns it — `current_period_end`
 *  on the **items**, which is where it lives in this API version and the
 *  thing `paidThroughOf` exists to read in one place.
 *
 *  Exported so every billing suite builds the same shape: a double that
 *  put the period on the subscription itself would pass a test that the
 *  live API fails. */
export function subscriptionDouble(a: {
  id: string;
  customer: string;
  periodEnd: Date;
  status?: string;
  cancelAtPeriodEnd?: boolean;
  cancelAt?: Date;
  /** The Price the subscription is on, and when it started. */
  price?: { id: string; unit_amount: number; startedAt: Date };
}): Record<string, unknown> {
  return {
    id: a.id,
    customer: a.customer,
    status: a.status ?? "active",
    cancel_at_period_end: a.cancelAtPeriodEnd ?? false,
    // Classic billing sets `cancel_at` beside the flag; flexible billing sets it alone.
    cancel_at: a.cancelAt ? Math.floor(a.cancelAt.getTime() / 1000) : a.cancelAtPeriodEnd ? Math.floor(a.periodEnd.getTime() / 1000) : null,
    items: { data: [{ current_period_end: Math.floor(a.periodEnd.getTime() / 1000), ...(a.price && { price: { id: a.price.id, unit_amount: a.price.unit_amount } }) }] },
    ...(a.price && { start_date: Math.floor(a.price.startedAt.getTime() / 1000) }),
  };
}

/** The SDK's own error classes, as a failing call throws them. */
export const stripeErrors = {
  connection: (): Error => new Stripe.errors.StripeConnectionError({ message: "An error occurred with our connection to Stripe." }),
  unavailable: (): Error => new Stripe.errors.StripeAPIError({ message: "Service unavailable", statusCode: 503 }),
  rateLimited: (): Error => new Stripe.errors.StripeRateLimitError({ message: "Too many requests", statusCode: 429 }),
  refused: (): Error => new Stripe.errors.StripePermissionError({ message: "The provided key does not have the required permissions.", statusCode: 403 }),
  disputed: (): Error =>
    new Stripe.errors.StripeInvalidRequestError({ message: "Charge is disputed.", code: "charge_disputed", statusCode: 400 }),
};

/** Thrown where the real SDK would throw. */
function raise(error: Error | null): void {
  if (error !== null) throw error;
}

/** What Stripe throws when the id names nothing it holds — including every
 *  test-mode id asked for with a live-mode key, which is the crossing
 *  issue 889 is about. `code` is the handle the product reads, so the
 *  double wears it: a double that threw a bare `Error` here would pass a
 *  boot assertion the live API fails. */
function resourceMissing(what: string): Error {
  const error = new Error(`No such ${what}`) as Error & { code: string; statusCode: number };
  error.code = "resource_missing";
  error.statusCode = 404;
  return error;
}

export function stripeDouble(state: StripeDoubleState): Stripe {
  const double = {
    prices: {
      retrieve: async (id: string) => {
        raise(state.priceError);
        const price = id === "price_list_fixture" ? state.listPrice : state.price;
        if (price === null) throw resourceMissing("price");
        return price;
      },
      create: async (params: Record<string, unknown>) => {
        state.pricesCreated.push(params);
        return { id: `price_created_${state.pricesCreated.length}` };
      },
    },
    coupons: {
      retrieve: async () => {
        raise(state.couponError);
        if (state.coupon === null) throw resourceMissing("coupon");
        return state.coupon;
      },
    },
    charges: {
      create: async () => {
        state.chargesCreated += 1;
        return { id: "ch_should_never_happen" };
      },
      retrieve: async (id: string) => (id === "ch_1" ? { id, customer: "cus_u1", payment_intent: "pi_ch_1" } : Promise.reject(resourceMissing("charge"))),
    },
    checkout: {
      sessions: {
        create: async (params: Record<string, unknown>) => {
          raise(state.sessionCreateError);
          const id = `${state.sessionPrefix}${state.nextSessionId++}`;
          state.created.push(params);
          const session = { id, status: "open", url: `https://checkout.stripe.com/${id}`, created: Math.floor(Date.now() / 1000), ...params };
          state.sessions.set(id, session);
          return session;
        },
        retrieve: async (id: string) => {
          raise(state.sessionRetrieveError);
          const session = state.sessions.get(id);
          if (session === undefined) throw resourceMissing("checkout.session");
          return session;
        },
        expire: async (id: string) => void state.sessions.set(id, { ...state.sessions.get(id), status: "expired" }),
        list: async () => {
          raise(state.listError);
          return { data: state.listed };
        },
      },
    },
    subscriptions: {
      cancel: async (id: string) => {
        raise(state.cancelError);
        state.cancelled.push(id);
        const ended = state.subscriptions.get(id);
        if (ended !== undefined) state.subscriptions.set(id, { ...ended, status: "canceled" });
        return { id, status: "canceled" };
      },
      retrieve: async (id: string, params?: { expand?: string[] }) => {
        raise(state.subscriptionRetrieveError);
        const subscription = state.subscriptions.get(id);
        if (subscription === undefined) throw new Error("no such subscription");
        // Stripe sends a discount's coupon as its id unless the caller expands it, so a missing expand fails here too.
        if (params?.expand?.includes("discounts.source.coupon") || !Array.isArray(subscription.discounts)) return subscription;
        const discounts = subscription.discounts as { source: { coupon: { id: string } } }[];
        return { ...subscription, discounts: discounts.map((d) => ({ ...d, source: { ...d.source, coupon: d.source.coupon.id } })) };
      },
      update: async (id: string, params: Record<string, unknown>) => {
        raise(state.subscriptionUpdateError);
        const subscription = state.subscriptions.get(id);
        if (subscription === undefined) throw new Error("no such subscription");
        state.subscriptionUpdates.push({ id, params });
        const updated = { ...subscription, ...params };
        state.subscriptions.set(id, updated);
        return updated;
      },
      // With no status asked, Stripe answers every one that is not cancelled.
      // Awaited it is the first page; iterated it is every one, as the SDK's list is.
      list: (params: { customer: string; status?: string; limit: number }) => {
        const read = async () => (raise(state.subscriptionListError), [...state.subscriptions.values()].filter((s) => s.customer === params.customer && (params.status === undefined ? s.status !== "canceled" : s.status === params.status)));
        return {
          then: (...settle: Parameters<Promise<unknown>["then"]>) => read().then((all) => ({ data: all.slice(0, params.limit) })).then(...settle),
          [Symbol.asyncIterator]: async function* () { yield* await read(); },
        };
      },
    },
    invoices: {
      list: async (params: { subscription: string; status?: string; limit: number }) => (raise(state.invoiceListError), { data: (params.status === "open" ? (state.openInvoices.get(params.subscription) ?? []).map((id) => ({ id })) : (state.paidInvoices.get(params.subscription) ?? [])).slice(0, params.limit) }),
      voidInvoice: async (id: string) => state.openInvoices.forEach((ids, subscription) => state.openInvoices.set(subscription, ids.filter((each) => each !== id))),
    },
    invoicePayments: {
      list: async (params: { payment: { payment_intent: string } }) => {
        raise(state.invoicePaymentsError);
        if (state.nameYears.has(params.payment.payment_intent)) return { data: [{ invoice: { parent: null, metadata: { name_year: "2027" } } }] };
        const subscription = state.paidFor.get(params.payment.payment_intent);
        return { data: subscription === undefined ? [] : [{ invoice: { parent: { type: "subscription_details", subscription_details: { subscription } }, lines: invoiceLines(state.paidTo.get(params.payment.payment_intent) ?? new Date()) } }] };
      },
    },
    refunds: {
      create: async (params: Record<string, unknown>, options?: { idempotencyKey?: string }) => {
        state.refundsCreated.push({ params, idempotencyKey: options?.idempotencyKey });
        return { id: `re_${state.refundsCreated.length}`, status: "succeeded" };
      },
    },
    customers: { update: async (...call: unknown[]) => void state.customerUpdates.push(call.slice(0, 2)) },
    billingPortal: {
      configurations: {
        list: async function* () {
          yield* state.portalConfigurations.map((c, i) => ({ ...c, id: `bpc_${i + 1}` }));
        },
        create: async (params: Record<string, unknown>) => {
          raise(state.portalError);
          state.portalConfigurations.push(params);
          return { id: `bpc_${state.portalConfigurations.length}` };
        },
      },
      sessions: {
        create: async (params: Record<string, unknown>) => {
          raise(state.portalError);
          state.portalSessions.push(params);
          return {
            id: `bps_${state.portalSessions.length}`,
            url: `https://billing.stripe.com/p/session/${state.portalSessions.length}`,
          };
        },
      },
    },
    webhooks: {
      // The real `constructEvent` throws on a bad signature and returns the
      // parsed event on a good one. The double keeps both behaviours,
      // because "verification precedes parsing" is asserted by observing
      // which of the two fails first.
      constructEvent: (body: Buffer | string, signature: string, secret: string) => {
        if (!state.verifies || signature.length === 0 || secret.length === 0) {
          throw new Error("No signatures found matching the expected signature for payload");
        }
        if (state.event !== null) return state.event;
        return JSON.parse(typeof body === "string" ? body : body.toString("utf8"));
      },
    },
  };
  return double as unknown as Stripe;
}
