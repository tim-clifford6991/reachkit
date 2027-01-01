// BUILD §4.4, §4.5, §4.6, §13 — the one place a `/app` surface learns whose
// account it is.
//
// `currentSession()` (§13, `src/lib/account/identity/session.ts`) has existed; the shell, Overview,
// the calendar and the draft view were all written before it and each carried its own stand-in.
// This module is the one seam that replaces all four, so the four surfaces cannot come to disagree
// about which customer they are drawing — and so there is one place to read to know how the answer
// is reached.
//
// **One read per request.** `React.cache` memoises the whole resolution:
// the layout and the screen each ask, and one signed-token check, one
// `users` read with its site embedded serves all of them. A Server Function
// that writes asks with `"write"`, which has Supabase check the user afresh.
//
// **Two refusals, and they are different facts.** No session at all is §4.3's refusal: back to
// `/signin`, saying nothing about whether an account or a payment exists. A session whose account
// has no site row yet is not signed out — it is a customer who has paid and not finished setup —
// and it belongs at `/setup`, which is where `src/middleware.ts`'s setup gate already sends it.
// Answering `/signin` for that would sign a paying customer out of their own account.
import { cache } from "react";
import { redirect } from "next/navigation";
import { homepageOf, type Homepage } from "@/lib/market/homepage";
import { siteZone } from "@/lib/scan/weekly/week";
import { inDemo } from "./demo";

/** The three facts Settings › Account reads, which exist before setup names a website. */
export type LeavingAccount = Pick<AppAccount, "userId" | "siteId"> & { timeZone: string };

/** Everything a `/app` surface may know about who is asking: there is
 *  nowhere on this shape for a credential, an email address or a billing
 *  fact to live. */
export interface AppAccount {
  userId: string;
  siteId: string;
  /** Empty only for a homepage whose name is not bought yet. */
  domain: string;
  /** Present where the business has no website and we keep its homepage. */
  homepage?: Homepage;
  /** When the site was created. §4.4 counts "Week n" from here. */
  createdAt: Date;
  /** The customer's stated zone, or `null` where the customer has not stated one. Nullable by design
   * — no read path falls back to the server's. */
  timeZone: string | null;
}

/** Why a surface has no account to draw. Two members, because the two are
 *  different facts with different destinations. */
export type NoAccount = "no_session" | "no_site";

export type AppAccountResult =
  | { ok: true; account: AppAccount }
  | { ok: false; because: NoAccount };

/** How the session behind the account is read: `page` from the signed
 *  token, for a render; `write` with Supabase checking the user afresh, for
 *  a Server Function that changes something. */
export type SessionCheck = "page" | "write";

/** Answers who is asking, from Supabase's session and one site read. No
 *  surface reads the cookie itself. */
async function fromSession(check: SessionCheck): Promise<AppAccountResult> {
  // Imported at the call and not at the top. `currentSession` reaches
  // `@/lib/db` through the identity store, which parses every environment
  // binding the moment it is evaluated — a static import here would put a
  // database client in the module graph of every screen this seam serves,
  // and take them down anywhere that graph loads without one (the layout
  // conformance build, the presentation sweeps, `next build`'s own
  // page-data collection). The same reason `settings/provider.ts` and
  // `calendar/provider.ts` defer theirs — and `./store` is deferred with
  // it, for the same reason.
  const { currentAccount, pageAccount } = await import("@/lib/account/identity");
  const session = await (check === "write" ? currentAccount() : pageAccount());
  if (session === null) return { ok: false, because: "no_session" };

  const row = session.site;
  const homepage = homepageOf({ homepage: row?.homepage });
  // A site the account does not own is not this account's site, and one with no address yet belongs at setup, save a set-up homepage waiting for its name.
  if (row === null || row.user_id !== session.userId || (row.domain === null && (homepage === null || row.setup_completed_at === null))) {
    return { ok: false, because: "no_site" };
  }

  return {
    ok: true,
    account: {
      userId: session.userId,
      siteId: row.id,
      domain: row.domain ?? "",
      ...(homepage === null ? {} : { homepage }),
      createdAt: new Date(row.created_at),
      timeZone: row.timezone,
    },
  };
}

/** The nil UUID: no `users` row holds it, so every email, billing,
 *  notification and owner read keyed on the demo's user finds nothing. */
const DEMO_USER_ID = "00000000-0000-0000-0000-000000000000";

/** ReachKit's own account, read-only: the `DEMO_DOMAIN` site. No session, no visit stamp.
 *  Without that site it throws: an error page is never cached, and a drawn one would be invented. */
export async function demoAccount(): Promise<AppAccountResult> {
  const [{ env }, { demoSite }] = await Promise.all([import("@/lib/config/env"), import("./store")]);
  const row = env.DEMO_DOMAIN === undefined ? null : await demoSite(env.DEMO_DOMAIN);
  if (row === null) throw new Error(`the live demo has no site to draw: DEMO_DOMAIN is ${env.DEMO_DOMAIN ?? "unset"}`);
  return {
    ok: true,
    account: {
      userId: DEMO_USER_ID,
      siteId: row.id,
      domain: row.domain,
      createdAt: new Date(row.created_at),
      timeZone: row.timezone,
    },
  };
}

export { enterDemo, inDemo } from "./demo";

/** Who is asking, or why not. Request-cached, so every surface on one
 *  render resolves the same account without asking twice. */
export const appAccount = cache(async function appAccount(): Promise<AppAccountResult> {
  return inDemo() ? demoAccount() : fromSession("page");
});

/** Who is asking a Server Function that writes, with Supabase checking the
 *  user afresh. Never cached: the write is the request's one ask. */
export async function appAccountForWrite(): Promise<AppAccountResult> {
  return fromSession("write");
}

/**
 * The account, or the §4.3 refusal.
 *
 * `redirect()` throws, so this never returns a null-ish account and no
 * caller has to remember to check one. A missing session goes to the
 * sign-in prompt — "asks for an address and says nothing about whether an
 * account or a payment exists" — and a session with no site goes to setup,
 * which is the same destination `src/middleware.ts`'s gate would have sent
 * it to.
 */
export async function requireAppAccount(check: SessionCheck = "page"): Promise<AppAccount> {
  const result = await (check === "write" ? appAccountForWrite() : appAccount());
  if (result.ok) return result.account;
  redirect(result.because === "no_session" ? "/signin" : "/setup");
}

/**
 * The account, with its site's zone.
 *
 * No date is drawn in the server's zone, so every date the shell, the calendar and Overview state
 * is site-local and all three ask this one. A site still without a zone gets SPEC §7's fallback
 * here.
 */
export async function requireSetUpAccount(check: SessionCheck = "page"): Promise<AppAccount & { timeZone: string }> {
  const account = await requireAppAccount(check);
  return { ...account, timeZone: await storedZoneOf(account) };
}

/**
 * The account while setup is unfinished, else `null`. The setup gate lets such an account reach only the way out,
 * so what this names is the account on Settings › Account. A zone not yet stored reads as UTC and is not written.
 */
export const unfinishedAccount = cache(async function unfinishedAccount(): Promise<LeavingAccount | null> {
  if (inDemo()) return null;
  const [{ pageAccount }, { readSetupGateState }] = await Promise.all([
    import("@/lib/account/identity"),
    import("../../setup/gate-state"),
  ]);
  const [session, setup] = await Promise.all([pageAccount(), readSetupGateState()]);
  if (session === null || session.site === null || setup === null || setup.complete) return null;
  return { userId: session.userId, siteId: session.site.id, timeZone: siteZone(session.site.timezone) };
});

/** Settings › Account's reads: leaving never requires finishing setup. */
export async function requireLeavingAccount(): Promise<LeavingAccount> {
  return (await unfinishedAccount()) ?? requireSetUpAccount();
}

/**
 * The site's zone, storing the country's (else UTC) while none is stored.
 *
 * Only once setup is finished: a layout and its page render in parallel, and
 * a fallback stored before setup's submit would refuse the browser's zone
 * there. Unreadable progress stores it too, since a redirect could loop.
 * The imports are deferred for `fromSession`'s reason: they reach the database.
 */
export async function storedZoneOf(account: AppAccount): Promise<string> {
  if (account.timeZone !== null) return account.timeZone;
  const [{ readSetupGateState }, { adoptBrowserTimezone }] = await Promise.all([
    import("../../setup/gate-state"),
    import("@/lib/publish/settings"),
  ]);
  const setup = await readSetupGateState();
  if (setup !== null && !setup.complete) redirect("/setup");
  return (await adoptBrowserTimezone(account.siteId, null)).zone;
}

/** The live demo's account: no `users` row holds its user, so nothing keyed on it may be read. */
export function isDemoAccount(account: Pick<AppAccount, "userId">): boolean {
  return account.userId === DEMO_USER_ID;
}
