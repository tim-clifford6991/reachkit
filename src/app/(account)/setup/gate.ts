// BUILD §4.3 — the incomplete-setup gate: one allow-list, and the way out
// is never gated.
//
// "Setup `/setup` — post-payment, once." A founder who has paid and has
// not answered the three questions belongs on `/setup`, and a founder who
// has answered them is never asked again. Both halves are this file, and
// this file is the only place either is decided: `setupRedirectFor` holds
// no per-route branch, and the enforcement point holds no setup knowledge
// beyond calling it.
//
// The gate is enforced in `src/app/(account)/layout.tsx`, not in
// `src/middleware.ts`: it names the asking account (`currentSession()` and
// a `sites` read), and a database round trip in front of every request is
// the cost the layout avoids, since it runs once per account screen.
//
// `src/app/api/**` is outside that layout, so no API route is gated; the
// allow-list's four `/api/*` rows record the promise a future enforcement
// point must honour, and every route handler authenticates on its own.
//
// A layout is not told its own path, so the path arrives as one request
// header the boundary sets — `GATE_PATH_HEADER`, below.
//
// **The exception is data, not an `if` repeated in every route.** A
// customer who has paid is never required to finish setup in order to
// leave: cancelling, resuming, exporting, reaching invoices, signing out
// and deleting the account all stay reachable with setup unfinished, and
// cancelling there runs the identical path a finished customer's does —
// there is no setup-aware branch in it to add later, because the gate
// never runs on those paths at all.
//
// Pure: no clock, no database, no request object. `src/middleware.ts`
// imports `GATE_PATH_HEADER` from here, so a session or store import would
// load them in front of every request. Which account is asking is
// `gate-state.ts`'s, which the middleware never imports.
import type { SetupProgressState } from "./submit";

/** Where an unfinished founder is sent, and where a finished one is taken
 *  when they return to setup. Internal route names, not customer-visible
 *  strings. */
export const SETUP_PATH = "/setup";
export const APP_PATH = "/app";
/** Where a homepage's facts are filled in, which is what its setup opens onto. */
export const BUSINESS_PATH = "/app/business";

/**
 * The header the authorisation boundary writes the request's own path
 * into, so the `(account)` layout — which Next does not tell its path —
 * can ask `setupRedirectFor` about it.
 *
 * **Set by `src/middleware.ts`, never read from the client.** It is
 * written onto a *clone* of the incoming headers with `.set()`, which
 * overwrites whatever the caller sent, so a request that arrives carrying
 * `x-rk-path: /app/settings/account` for `/app` is gated as `/app`. A request that
 * did not pass through the boundary carries no path, and the layout treats
 * that the way it treats an unnameable account: it lets the request
 * through rather than guessing at one.
 */
export const GATE_PATH_HEADER = "x-rk-path";

/**
 * The one allow-list. Everything a paid customer needs in order to leave,
 * plus setup's own screens and the endpoints that complete it.
 *
 * A trailing `/*` matches that prefix and every path beneath it; every
 * other entry matches exactly. Anything not matched here is gated while
 * setup is unfinished — the default for a route nobody thought about is
 * "sent to setup", never "let through", so a new account route cannot
 * escape the gate by omission the way it cannot escape the session check
 * in `src/middleware.ts`.
 *
 * The four `/api/*` rows name endpoints that do not exist on disk yet (§13). They are declared here
 * rather than added later on purpose: the promise is that leaving never requires finishing setup,
 * and a list that acquires that property one route at a time would have been wrong on the day each
 * route landed.
 */
export const SETUP_INCOMPLETE_ALLOWLIST: readonly string[] = Object.freeze([
  // Setup itself — the screen, the waiting screen, and the three
  // endpoints they call. A gate that redirected the submit to the screen
  // that posts it would be a loop no founder could leave.
  "/setup",
  "/setup/*",
  "/api/setup",
  "/api/setup/*",
  // The way out. Settings › Account is where cancelling, resuming, exporting, invoices, sign-out
  // and deletion all live.
  "/app/settings/account",
  "/api/settings",
  "/api/export",
  "/api/account/*",
  "/api/stripe/portal",
]);

/** First match over the allow-list. Exact, or a prefix where the entry
 *  ends `/*`. */
export function isAllowedWhileIncomplete(path: string): boolean {
  return SETUP_INCOMPLETE_ALLOWLIST.some((entry) => {
    if (!entry.endsWith("/*")) return entry === path;
    const prefix = entry.slice(0, -1); // keep the trailing slash
    return path.startsWith(prefix);
  });
}

/**
 * Where this request should go instead, or `null` to let it through.
 *
 * Three arms:
 *   - setup unfinished, path not allow-listed → `/setup`
 *   - setup finished, path is setup           → `/app`, or for a homepage,
 *     which has nothing to connect, Your Business from either step
 *   - anything else                           → `null`
 *
 * `setup: null` means "which account this is, is not knowable here" —
 * `readSetupGateState`'s answer where no session names an account, or
 * where the row that would say cannot be read. It lets the request
 * through: a gate that redirected on an unknown account would send every
 * signed-in customer to setup.
 */
export function setupRedirectFor(a: {
  setup: SetupProgressState | null;
  path: string;
}): string | null {
  if (a.setup === null) return null;

  if (a.setup.complete) {
    if (a.setup.homepage === true) return a.path === SETUP_PATH || a.path === `${SETUP_PATH}/connect` ? BUSINESS_PATH : null;
    // "when they return to it, then they are not asked the three decisions again and are taken
    // onward". Only `/setup` itself is redirected — `/setup/waiting` now sends everyone to the app
    // on its own.
    return a.path === SETUP_PATH ? APP_PATH : null;
  }

  return isAllowedWhileIncomplete(a.path) ? null : SETUP_PATH;
}
