// src/lib/account/identity/request-session.ts — BUILD §13
//
// The middleware's one question — is anybody signed in on this request? —
// answered by the session token's signature, checked here against the
// project's published key (`getClaims()`), so a navigation makes no round
// trip to the sign-in server. A forged or unsigned token never passes; a
// session revoked elsewhere reads until its token expires, exactly as a page
// render accepts, and every write still asks the server (`currentSession()`).
//
// **The refresh rides back out.** An expired token is refreshed here, because
// a Server Component cannot set a cookie, and the new cookies are returned so
// `src/middleware.ts` puts them on both the request the render reads and the
// response the browser keeps.
import type { NextRequest } from "next/server";
import { isAuthCookieName } from "./addresses";
import { identityAuth, type CookieToSet } from "./auth";

export async function requestUser(
  req: NextRequest
): Promise<{ userId: string | null; refreshed: CookieToSet[] }> {
  const refreshed: CookieToSet[] = [];
  if (!req.cookies.getAll().some((c) => isAuthCookieName(c.name))) {
    return { userId: null, refreshed };
  }
  const user = await identityAuth().sessionClaims({
    getAll: () => req.cookies.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (list) => {
      for (const cookie of list) {
        req.cookies.set(cookie.name, cookie.value);
        refreshed.push(cookie);
      }
    },
  });
  return { userId: user?.userId ?? null, refreshed };
}
