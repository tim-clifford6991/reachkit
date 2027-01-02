// The Content-Security-Policy every ReachKit page is answered under. Shared by
// `src/middleware.ts`, which picks a page's class and mints the nonce, and
// `next.config.ts`, which states the fixed policy of the pages its matcher skips.
//
// Every string here is internal: directive names and the origins they name.
import { createHash } from "node:crypto";
import { TOOL_TAGS } from "../../lib/analytics/ref";
import { THEME_SCRIPT } from "../_theme/theme";

/** Vercel's preview toolbar, which the platform injects into a preview
 *  deployment's HTML. Production never gets the toolbar, so its policy names
 *  none of these. */
const VERCEL_LIVE = "https://vercel.live";
const VERCEL_LIVE_IMG = "https://vercel.com";
const VERCEL_LIVE_FONTS = "https://assets.vercel.com";
const VERCEL_LIVE_SOCKET = "wss://ws-us3.pusher.com";

/** `form-action` is enforced across the redirect that follows a POST, and
 *  `/pricing`'s control redirects to Stripe Checkout, so a JavaScript-free
 *  checkout needs these named. */
const STRIPE_CHECKOUT = "https://checkout.stripe.com";
const STRIPE_BILLING = "https://billing.stripe.com";

/** The live demo's own host, `demo.` before the app's, so no session cookie reaches it; a loopback app's is
 *  `demo.localhost`, which needs no DNS. Both origins are null when the binding does not parse. */
export function demoOrigins(): { app: string; demo: string } | null {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    const app = url.origin;
    url.hostname = `demo.${["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? "localhost" : url.hostname}`;
    return { app, demo: url.origin };
  } catch {
    return null;
  }
}

/** The root document's before-paint theme script, by hash: a page rendered
 *  per request no longer reads its nonce to stamp it. */
const THEME_HASH = `'sha256-${createHash("sha256").update(THEME_SCRIPT).digest("base64")}'`;

/** How a page's scripts are allowed: by this request's nonce, on a page that
 *  reflects a request value, carries a token or draws model-written HTML; by
 *  origin and inline, on every other ReachKit page (SRI on Next's bootstrap and
 *  preinit script files; client-component and lazily loaded chunks load under
 *  `'self'` only); or not at all, on a customer's host, whose pages ship no script. */
export type ScriptRule = { nonce: string } | "fixed" | "none";

/**
 * The policy a page is answered under.
 *
 * With a nonce, `script-src` has no `'unsafe-inline'`: an injected script does
 * not run. `'strict-dynamic'` is absent because it would make `'self'` inert.
 * The fixed policy names no hash or nonce, because either one disables
 * `'unsafe-inline'`; the rest of the policy still holds an injected script to
 * this origin.
 *
 * `style-src` keeps `'unsafe-inline'`: no nonce reaches a `style="…"`
 * attribute. `upgrade-insecure-requests` is absent; HSTS does its job.
 */
export function contentSecurityPolicy(script: ScriptRule, isDev: boolean, siteIcons: boolean | string = false, toolbar = true, framedBy = "'none'"): string {
  const live = (...origins: string[]): string => (toolbar ? ` ${origins.join(" ")}` : "");
  const demo = demoOrigins();
  const allowed = typeof script === "object" ? ` 'nonce-${script.nonce}' ${THEME_HASH}` : " 'unsafe-inline'";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${framedBy}`,
    `form-action 'self' ${STRIPE_CHECKOUT} ${STRIPE_BILLING}`,
    // React reconstructs server stacks with `eval` in development and nowhere else.
    script === "none" ? "script-src 'none'" : `script-src 'self'${allowed}${live(VERCEL_LIVE)}${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'${live(VERCEL_LIVE)}`,
    `img-src 'self' data: blob:${live(VERCEL_LIVE, VERCEL_LIVE_IMG)}${siteIcons === true ? " https:" : siteIcons ? ` ${siteIcons}` : ""}`,
    `font-src 'self'${live(VERCEL_LIVE, VERCEL_LIVE_FONTS)}`,
    `connect-src 'self'${live(VERCEL_LIVE, VERCEL_LIVE_SOCKET)}${isDev ? " ws:" : ""}`,
    // The landing frames the live demo, which answers on its own host.
    `frame-src 'self'${demo === null ? "" : ` ${demo.demo}`}${live(VERCEL_LIVE)}`,
  ].join("; ");
}

/** The pages that echo what a visitor typed, carry a single-use token or insert model-written HTML raw
 *  (the lead's free page): only they keep the nonce. */
const NONCE_ROUTE = new RegExp(
  `^/(?:(?:app|setup)(?:/.*)?|(?:veto|opt-out|pause|unsubscribe)/.+|first-page(?:/[^/]+)?|website-setup/.+|tools/(?:${Object.keys(TOOL_TAGS).join("|")})|scans)$`
);

export function nonceRoute(pathname: string): boolean {
  return NONCE_ROUTE.test(pathname);
}

/** The prerendered public pages. `src/middleware.ts`'s `matcher` restates these two lists as literals,
 *  because Next reads that `config` from source. */
const PAGES = "pricing|about|how-it-works|website-setup|privacy|terms|imprint|dpa|compare|teardowns|tools|ai-search-statistics";
const PAGES_UNDER = "compare|teardowns|answers";

/** The static pages as a `headers()` source. */
export const STATIC_PAGES_SOURCE = `/((?:${PAGES})?|(?:${PAGES_UNDER})/[^/]+)`;
