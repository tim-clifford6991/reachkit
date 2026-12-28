// src/lib/account/checkout/params.ts — BUILD §13
//
// **What checkout asks, and nothing else.** The card details and the email
// (docs/SPEC.md §3 Checkout asks for card and email). The address is asked only
// where Stripe needs it; no tax ID, phone number or custom field is asked.
//
// The negative fields are written out so adding a question is a visible diff
// against an asserted object rather than an argument at a call site.
//
// `automatic_tax: { enabled: false }`: no Stripe Tax at launch. No `allow_promotion_codes`: Stripe
// refuses it beside `discounts`, and left out it shows no code field (one plan).
//
// **Frozen, and asserted key by key.** `tests/account/checkout/params.test.ts`
// asserts the object has exactly these keys, so a field added here fails
// until somebody says what it asks the buyer for.
import { LAUNCH_COUPON_ID, PRICE_CURRENCY } from "@/lib/config/constants";
import { offerSlots, phaseAt } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";
import { stripeValues, type StripeMode } from "../stripe/client";

export interface CheckoutParams {
  readonly mode: "subscription";
  readonly line_items: readonly [{ readonly price: string; readonly quantity: 1 }];
  /** Stripe asks for an address only where the payment method needs one. */
  readonly billing_address_collection: "auto";
  readonly tax_id_collection: { readonly enabled: false };
  readonly automatic_tax: { readonly enabled: false };
  // No `customer_creation`: Stripe accepts it in `payment` mode only and
  // refuses a subscription session that carries it. Subscription mode
  // creates the customer either way, which is what `record.ts` reads back.
  readonly phone_number_collection: { readonly enabled: false };
  readonly custom_fields: readonly [];
  /** Launch only: the list Price less the launch coupon, so Stripe's page shows the list price, the offer's name and what is paid. */
  readonly discounts?: readonly [{ readonly coupon: typeof LAUNCH_COUPON_ID }];
  /** The same currency wherever the buyer is. */
  readonly currency: typeof PRICE_CURRENCY;
  /** Words beside Subscribe, not a field: the guarantee, led in the launch by the lock Stripe's page cannot show. */
  readonly custom_text: { readonly submit: { readonly message: string } };
}

/** The buyer's own page where one is written, then the launch's price, lock and deadline first, which Stripe's page cannot show; a restart carries no guarantee, which covers a first payment only. Stripe renders `**` as bold. */
function submitMessage(at: Date, restart: boolean, page: string | null): string {
  const s = offerSlots(at);
  const first = page === null ? "" : `${copy("flow.stripe", { title: page })} `;
  const close = restart ? copy("offer.restart.note") : `**${copy("offer.guarantee.title", s)}.** ${copy("offer.guarantee.how")}`;
  return phaseAt(at).phase === "launch" ? `${first}**${copy("offer.banner.price", s)}** ${copy("offer.locked.ends", s)} ${close}` : `${first}${close}`;
}

/** Built once per call rather than at module load: the Price binding is read
 *  when checkout runs, and the discount chosen by `at`, the moment checkout starts. */
export function checkoutParams(at: Date, restart = false, stripeMode: StripeMode = "main", page: string | null = null): CheckoutParams {
  return Object.freeze({
    mode: "subscription",
    line_items: Object.freeze([
      Object.freeze({ price: stripeValues(stripeMode).listPrice, quantity: 1 as const }),
    ] as const),
    ...(phaseAt(at).phase === "launch" && { discounts: Object.freeze([Object.freeze({ coupon: LAUNCH_COUPON_ID })] as const) }),
    billing_address_collection: "auto",
    tax_id_collection: Object.freeze({ enabled: false as const }),
    automatic_tax: Object.freeze({ enabled: false as const }),
    phone_number_collection: Object.freeze({ enabled: false as const }),
    custom_fields: Object.freeze([] as const),
    currency: PRICE_CURRENCY,
    custom_text: Object.freeze({ submit: Object.freeze({ message: submitMessage(at, restart, page) }) }),
  } as const);
}
