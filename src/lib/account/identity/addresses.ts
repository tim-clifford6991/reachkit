// src/lib/account/identity/addresses.ts — BUILD §13
//
// The names identity and the surfaces around it must agree on: which cookies are a Supabase Auth
// session, where a sign-in link points, and the marker that puts the dead-link line on the sign-in screen.
//
// **This module imports nothing, and that is load-bearing.**
// `src/middleware.ts` reads the session cookie's name on every request and
// asks the network only when one is present; every other file in this
// directory pulls `env`, `@supabase/ssr` and `@/lib/db`. A leaf with no
// imports is what lets the one allow-list and the one issuer share a
// spelling instead of each holding its own copy.
//
// Every name here is an internal one: a cookie's wire name, a route, a query marker. None is a
// sentence anybody reads, so none is a copy key.

/** Supabase Auth's session cookie: `sb-{ref}-auth-token`, split into `.0`, `.1`, … chunks when it
 * outgrows one cookie. The `{ref}` is the first label of `SUPABASE_URL`'s host, which is
 * `@supabase/ssr`'s rule and not this product's, so it is matched rather than spelled. Its
 * presence is all `src/middleware.ts` checks before it asks Supabase who it is. */
const AUTH_COOKIE = /^sb-[^.]+-auth-token(\.\d+)?$/;

export function isAuthCookieName(name: string): boolean {
  return AUTH_COOKIE.test(name);
}

/** The account a tab was opened for, which its writes carry; and on a refused one, the address signed in now, URI-encoded. */
export const OPENED_FOR_HEADER = "x-rk-opened-for";
export const SIGNED_IN_AS_HEADER = "x-rk-signed-in-as";

/** The screen anyone without a session meets. */
export const SIGNIN_PATH = "/signin";

/** Where a link lands: Supabase's `token_hash` and the verification type ride in the query, on this
 * product's own host. Public by necessity — the whole point of the link is that its holder has no
 * session yet. Only a person's page load spends it, so a mail scanner that opens the link leaves
 * it working. */
export const CONFIRM_PATH = "/auth/confirm";

/** Where Stripe sends a completed Checkout Session. Public by necessity —
 *  the buyer has just paid and has no session yet. The route provisions
 *  (idempotent with the webhook), signs them in, and sends them to setup. */
export const CHECKOUT_RETURN_PATH = "/auth/checkout";

/** Stripe replaces this token in `success_url` with the session id. Must
 *  appear unencoded — `URLSearchParams` would turn the braces into `%7B`. */
export const CHECKOUT_SESSION_PLACEHOLDER = "{CHECKOUT_SESSION_ID}";

/** The marker a paid restart Checkout returns to Settings with; it carries no id and grants nothing. */
export const RESTARTED_QUERY_KEY = "restarted";

/** The query key Stripe's session id rides on at `CHECKOUT_RETURN_PATH`. */
export const CHECKOUT_SESSION_QUERY_KEY = "session_id";

/** The query key and values a checkout that never reached the vendor comes back with: wire names, not copy. */
export const CHECKOUT_QUERY_KEY = "checkout";
export const REFUSED_MARKER = "refused";
export const LIMITED_MARKER = "limited";
/** The website has a customer, so no press of Start can work. */
export const SOLD_MARKER = "sold";
/** Stripe's own way back, from a checkout that was left. */
export const BACK_MARKER = "back";

/** The two verification types a link of ours is ever issued as. */
export type ConfirmType = "magiclink" | "email_change";

/** The query keys a link carries. Supabase's own spelling, so a link is
 *  the shape its documentation describes. */
export const TOKEN_HASH_QUERY_KEY = "token_hash";
export const TYPE_QUERY_KEY = "type";

export function confirmTypeOf(value: string | null | undefined): ConfirmType | null {
  return value === "magiclink" || value === "email_change" ? value : null;
}

/** The query marker the sign-in screen reads to speak `signin.link_dead`. Expired, spent and
 * never-issued are one case with one line and one shape, "so someone holding a link that is not
 * theirs learns nothing about whether the address it was issued for has an account" — so this
 * marker names no reason, and there is only one of it. */
export const DEAD_LINK_MARKER = "dead";

/** The marker for a link opened by something that is not a person's page load; it says nothing about the link. */
export const LINK_OPEN_MARKER = "open";

/** The query key both markers ride on. */
export const LINK_QUERY_KEY = "link";

/** The landings a link may ask for past the default, by exact name, so the query can never send its holder off-site. */
export const LANDING_QUERY_KEY = "next";
/** Setup, where the mail a payment sends opens. */
export const SETUP_LANDING_PATH = "/setup";
export const CONNECT_LANDING_PATH = "/setup/connect";
/** Settings › Pages, where a broken destination is reconnected. */
export const PAGES_LANDING_PATH = "/app/settings/pages";

export function linkLandingOf(value: string | null | undefined): string | null {
  return value === SETUP_LANDING_PATH || value === CONNECT_LANDING_PATH || value === PAGES_LANDING_PATH ? value : null;
}

/** `url` asking to land on `landsOn`, where the redeem route allows it, else unchanged. */
export function landingOn(url: string, landsOn: string): string {
  if (linkLandingOf(landsOn) === null) return url;
  const at = new URL(url);
  at.searchParams.set(LANDING_QUERY_KEY, landsOn);
  return at.toString();
}

/** Where a link points, as a path and query. The origin is
 *  `NEXT_PUBLIC_APP_URL`'s and is added by the issuer, which is the one
 *  place that reads `env`. */
export function confirmLinkPath(tokenHash: string, type: ConfirmType): string {
  const query = new URLSearchParams({ [TOKEN_HASH_QUERY_KEY]: tokenHash, [TYPE_QUERY_KEY]: type });
  return `${CONFIRM_PATH}?${query.toString()}`;
}

/** The query a checkout return that could not sign its buyer in carries to the sign-in screen. */
export const FROM_QUERY_KEY = "from";
export const CHECKOUT_MARKER = "checkout";
/** The return whose account is open, so the payment is known to have gone through. */
export const PAID_MARKER = "paid";

/** The sign-in pages a redirect lands on, one fixed address per arrival, so each is prerendered saying its own line. */
export const SIGNIN_ARRIVALS = ["checkout", "paid", "expired", "open"] as const;
export type SignInArrival = (typeof SIGNIN_ARRIVALS)[number];

export function checkoutSignInPath(paid = false): string {
  return `${SIGNIN_PATH}/${paid ? "paid" : "checkout"}`;
}

/** Where a link that no longer works lands its holder. */
export function deadLinkPath(): string {
  return `${SIGNIN_PATH}/expired`;
}

/** Where a link opened by a scanner, a prefetch or an embedded load is sent, untouched. */
export function linkOpenPath(): string {
  return `${SIGNIN_PATH}/open`;
}
