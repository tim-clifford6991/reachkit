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
import { LAUNCH_COUPON_ID, PRICE_CURRENCY, PRICE_INTERVAL, SITE_PRICE_EUR_CENTS, SITE_START } from "@/lib/config/constants";
import { euros, offerSlots, phaseAt, priceAt } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";
import { stripeValues, type StripeMode } from "../stripe/client";
import type { SoldName } from "./origin";

/** Marks the site's line on Stripe's product, so it is known from the plan's whatever either costs later. */
export const SITE_LINE = Object.freeze({ line: "site" } as const);

/** The site's own line, for a business with no website. Priced here, not by a Price in Stripe's dashboard, so none has to exist or match first. */
const siteLine = () =>
  ({
    price_data: {
      currency: PRICE_CURRENCY,
      unit_amount: SITE_PRICE_EUR_CENTS,
      recurring: { interval: PRICE_INTERVAL },
      tax_behavior: "inclusive",
      product_data: { name: copy("plan.site"), metadata: { ...SITE_LINE } },
    },
    quantity: 1,
  }) as const;

/** The name's first year, paid once: no `recurring`, so the subscription never bills it again. */
const nameLine = ({ name, first, later }: SoldName) =>
  ({
    price_data: {
      currency: PRICE_CURRENCY,
      unit_amount: first * 100,
      tax_behavior: "inclusive",
      product_data: { name: copy("offer.site.name.product", { name }), description: copy("offer.site.name.later", { later: euros(later * 100) }), metadata: { line: "name" } },
    },
    quantity: 1,
  }) as const;

/** What a checkout sells beside the pages: nothing, the site alone for one who starts again, or the site with its name. */
type WithSite = boolean | SoldName;

type PlanLine = { readonly price: string; readonly quantity: 1 };

export interface CheckoutParams {
  readonly mode: "subscription";
  /** The pages plan alone for a business that has a website. */
  readonly line_items: readonly [PlanLine] | readonly [PlanLine, ReturnType<typeof siteLine>] | readonly [PlanLine, ReturnType<typeof siteLine>, ReturnType<typeof nameLine>];
  /** Only where a name is sold: its price is asked again after this, in Stripe's seconds. */
  readonly expires_at?: number;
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
function submitMessage(at: Date, restart: boolean, page: string | null, site: WithSite): string {
  const s = offerSlots(at);
  const first = page === null ? "" : `${copy("flow.stripe", { title: page })} `;
  const close = restart ? copy("offer.restart.note") : `**${copy("offer.guarantee.title", s)}.** ${copy(site === false ? "offer.guarantee.how" : "offer.site.guarantee")}`;
  // The card is saved here, so this is where they agree to the name's own yearly charge on it.
  if (site !== false) {
    const name = typeof site === "object" ? `${copy("offer.site.name", { first: euros(site.first * 100), later: euros(site.later * 100) })} ${copy("offer.site.name.years")} ${copy("offer.site.name.refund")}` : copy("offer.site.name.years");
    return `**${copy("offer.site.lines", { price: priceAt(at), sitePrice: euros(SITE_PRICE_EUR_CENTS) })}** ${close} ${name}`;
  }
  return phaseAt(at).phase === "launch" ? `${first}**${copy("offer.banner.price", s)}** ${copy("offer.locked.ends", s)} ${close}` : `${first}${close}`;
}

/** Built once per call rather than at module load: the Price binding is read
 *  when checkout runs, and the discount chosen by `at`, the moment checkout starts. */
export function checkoutParams(at: Date, restart = false, stripeMode: StripeMode = "main", page: string | null = null, site: WithSite = false): CheckoutParams {
  const plan = Object.freeze({ price: stripeValues(stripeMode).listPrice, quantity: 1 as const });
  return Object.freeze({
    mode: "subscription",
    line_items: site === false ? Object.freeze([plan] as const) : typeof site === "object" ? Object.freeze([plan, siteLine(), nameLine(site)] as const) : Object.freeze([plan, siteLine()] as const),
    ...(typeof site === "object" && { expires_at: Math.floor(at.getTime() / 1000) + SITE_START.checkoutMin * 60 }),
    ...(phaseAt(at).phase === "launch" && { discounts: Object.freeze([Object.freeze({ coupon: LAUNCH_COUPON_ID })] as const) }),
    billing_address_collection: "auto",
    tax_id_collection: Object.freeze({ enabled: false as const }),
    automatic_tax: Object.freeze({ enabled: false as const }),
    phone_number_collection: Object.freeze({ enabled: false as const }),
    custom_fields: Object.freeze([] as const),
    currency: PRICE_CURRENCY,
    custom_text: Object.freeze({ submit: Object.freeze({ message: submitMessage(at, restart, page, site) }) }),
  } as const);
}
