// src/lib/account/identity/session.ts — BUILD §13
//
// Reading the session on an authenticated request, and ending one.
//
// **The session is Supabase Auth's**. Its cookie is written by `@supabase/ssr` on a redemption
// (`/auth/confirm`) and refreshed by the middleware; this module never mints, signs or parses one.
// Who is asking is never this process believing a cookie: a write asks `getUser()`
// (`currentSession`), Supabase verifying the token; a page or layout render asks `getClaims()`
// (`pageSession`), the token's signature checked here against Supabase's published key, once per
// request.
//
// **`signOut` ends every session the account holds** (SPEC §3: "Sign-out is global"): Supabase's
// `signOut({ scope: "global" })` from the asking session, which revokes every device's refresh
// token.
//
// **`signOutEverywhere` is for a deleted account**, which ends every
// session the account holds, the asking one included, by the account's own
// id rather than a cookie: `auth.admin.signOut(token, "global")`. The other exception — a completed
// email change — uses `others` from the redemption itself
// (`email-change-complete.ts`).
import { cache } from "react";
import { cookies } from "next/headers";
import { identityAuth, type CookieIO } from "./auth";
import { identityStore, type SessionSite } from "./store";

export interface Session {
  readonly userId: string;
  /** The account's one site. `null` where no site row exists yet — §13
   *  opens an account before setup names a domain, so a session can
   *  legitimately precede a site, and inventing an id here would be a
   *  worse answer than saying so. */
  readonly siteId: string | null;
}

/** The session with its site row, so the `/app` and setup gates read no site of their own. */
export interface SessionAccount {
  readonly userId: string;
  readonly email: string;
  readonly site: SessionSite | null;
}

/**
 * This request's cookie jar as the session client reads and writes it.
 * A write from a Server Component throws (only a Server Function or a
 * Route Handler may set a cookie); that is caught, because the middleware
 * already wrote the refreshed session onto the response carrying this
 * render.
 */
export async function requestCookieIO(): Promise<CookieIO> {
  const jar = await cookies();
  return {
    getAll: () => jar.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (list) => {
      for (const cookie of list) {
        try {
          jar.set(cookie.name, cookie.value, cookie.options);
        } catch {
          // A Server Component render — see above.
        }
      }
    },
  };
}

/**
 * Who is making this request, or `null`, with Supabase checking the user
 * afresh. For a Server Function or a Route Handler. Total: no session, a
 * session Supabase does not recognise, one it has revoked, one belonging
 * to a tombstoned account and one whose account row cannot be read are all
 * `null`, and none of them says which.
 */
export async function currentAccount(): Promise<SessionAccount | null> {
  return accountSession(await identityAuth().sessionUser(await requestCookieIO()));
}

/**
 * Who is making this request, for a page or layout render: the signed token
 * checked locally, and one read per request however many layouts, pages
 * and headers ask. `null` on the same terms as `currentAccount`, except
 * that a session revoked on another device reads until its token expires.
 */
export const pageAccount = cache(async function pageAccount(): Promise<SessionAccount | null> {
  return accountSession(await identityAuth().sessionClaims(await requestCookieIO()));
});

export async function currentSession(): Promise<Session | null> {
  return sessionOf(await currentAccount());
}

export async function pageSession(): Promise<Session | null> {
  return sessionOf(await pageAccount());
}

function sessionOf(account: SessionAccount | null): Session | null {
  return account === null ? null : { userId: account.userId, siteId: account.site?.id ?? null };
}

async function accountSession(user: { userId: string } | null): Promise<SessionAccount | null> {
  if (user === null) return null;

  const read = await identityStore().sessionAccount(user.userId);
  // A store that cannot be read is not a session. Failing closed here costs
  // a customer one redirect to the sign-in screen; failing open would serve
  // an account's own pages on a claim nothing checked.
  if (!read.ok || read.account === null) return null;
  if (read.account.deleted_at !== null) return null;

  return { userId: user.userId, email: read.account.email, site: read.account.site };
}

/** SPEC §3: ends every session the account holds, on every device. */
export async function signOut(): Promise<void> {
  await identityAuth().endSession(await requestCookieIO());
}

/**
 * Ends every session the asking account holds — this one included — with
 * `auth.admin.signOut(token, "global")`. Refuses unless the request's own
 * session is `userId`'s, so no caller can end an account it is not signed
 * in as.
 */
export async function signOutEverywhere(userId: string): Promise<{ ok: boolean }> {
  const auth = identityAuth();
  const user = await auth.sessionUser(await requestCookieIO());
  if (user === null || user.userId !== userId) return { ok: false };
  return auth.signOutEverywhere(user.accessToken, "global");
}
