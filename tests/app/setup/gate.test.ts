// The incomplete-setup gate keeps the way out reachable with setup unfinished, and the middleware hands the layout a path no client can forge.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// Importing `@/middleware` loads the environment bindings it parses at module
// load. The harness applies them, the same way `routes.test.ts` does.
import "../../scan/run/harness";
import { NextRequest } from "next/server";
import {
  APP_PATH,
  GATE_PATH_HEADER,
  SETUP_INCOMPLETE_ALLOWLIST,
  SETUP_PATH,
  isAllowedWhileIncomplete,
  setupRedirectFor,
} from "@/app/(account)/setup/gate";
import type { SetupProgressState } from "@/app/(account)/setup/submit";
import { middleware } from "@/middleware";
import { OPENED_FOR_HEADER, SIGNED_IN_AS_HEADER } from "@/lib/account/identity/addresses";
import { addAuthUser, fakeIdentityAuth, newFakeAuth, signedInCookie } from "../../account/identity/fake-auth";
import { setIdentityAuth } from "../../stores";

/** #468: the middleware asks Supabase (`getUser()`) who a session cookie
 *  belongs to; this is the in-memory double, with one live session. */
const AUTH = newFakeAuth();
addAuthUser(AUTH, { id: "user-1", email: "founder@example.com" });
const SIGNED_IN = signedInCookie(AUTH, "user-1");
beforeEach(() => setIdentityAuth(fakeIdentityAuth(AUTH)));
afterEach(() => setIdentityAuth(null));

const PAID_AT = new Date(Date.UTC(2026, 8, 5, 9, 30, 0));

const INCOMPLETE: SetupProgressState = { complete: false, siteId: "site-1", paidAt: PAID_AT };
const COMPLETE: SetupProgressState = { complete: true, siteId: "site-1", completedAt: PAID_AT };

/** Every app path this product has on disk that is **not** a way out. */
const GATED_PATHS = ["/app", "/app/settings", "/app/settings/pages", "/app/calendar", "/app/draft/abc", "/api/report/x"] as const;

/** REQ-025 c5's exception, as concrete paths. */
const WAY_OUT = [
  "/app/settings/account",
  "/api/settings",
  "/api/export",
  "/api/account/session",
  "/api/account/delete",
  "/api/stripe/portal",
] as const;

describe("REQ-025 c5 — an incomplete founder is returned to /setup from every app path except the allow-list", () => {
  it.each(GATED_PATHS)("%s redirects to /setup", (path) => {
    expect(setupRedirectFor({ setup: INCOMPLETE, path })).toBe(SETUP_PATH);
  });

  it("a brand-new account route nobody added to the list is gated, not let through", () => {
    expect(
      setupRedirectFor({ setup: INCOMPLETE, path: "/app/some-route-added-after-this-test" })
    ).toBe(SETUP_PATH);
  });

  it("setup's own screens and endpoints are never gated — a gate on the submit would be a loop", () => {
    for (const path of ["/setup", "/setup/waiting", "/api/setup", "/api/setup/progress"]) {
      expect(setupRedirectFor({ setup: INCOMPLETE, path })).toBeNull();
    }
  });
});

describe('REQ-025 c5 — "no customer who has paid is ever required to complete setup in order to leave"', () => {
  it.each(WAY_OUT)("%s stays reachable with setup unfinished", (path) => {
    expect(isAllowedWhileIncomplete(path)).toBe(true);
    expect(setupRedirectFor({ setup: INCOMPLETE, path })).toBeNull();
  });

  it("cancelling runs the identical path a finished customer's does — the gate never sees it, so there is no setup-aware branch to add later", () => {
    // The discriminating assertion: the gate's answer for the cancel path
    // is the *same value* in both states, so nothing downstream of it can
    // branch on setup at all.
    const path = "/api/stripe/portal";
    expect(setupRedirectFor({ setup: INCOMPLETE, path })).toBe(
      setupRedirectFor({ setup: COMPLETE, path })
    );
    expect(setupRedirectFor({ setup: COMPLETE, path })).toBeNull();
  });
});

describe("REQ-025 c4 — a complete founder is taken onward and never re-asked the three", () => {
  it("/setup redirects to /app", () => {
    expect(setupRedirectFor({ setup: COMPLETE, path: SETUP_PATH })).toBe(APP_PATH);
  });

  it("every app path is left alone", () => {
    for (const path of [...GATED_PATHS, ...WAY_OUT]) {
      expect(setupRedirectFor({ setup: COMPLETE, path })).toBeNull();
    }
  });

  it("/setup/waiting is not redirected — the release decision there is the waiting screen's, not the gate's", () => {
    expect(setupRedirectFor({ setup: COMPLETE, path: "/setup/waiting" })).toBeNull();
  });
});

describe("an account the process cannot name is let through, never guessed at", () => {
  it.each([...GATED_PATHS, SETUP_PATH])("%s is not redirected when setup state is unknown", (path) => {
    expect(setupRedirectFor({ setup: null, path })).toBeNull();
  });
});

describe("the allow-list is data, not an `if` repeated per route", () => {
  it("a `/*` entry matches beneath its prefix and never the sibling that merely starts with the same letters", () => {
    expect(isAllowedWhileIncomplete("/api/account/anything/deeper")).toBe(true);
    expect(isAllowedWhileIncomplete("/api/accounts-elsewhere")).toBe(false);
  });

  it("every entry is an absolute path and none carries a query or a wildcard in the middle", () => {
    for (const entry of SETUP_INCOMPLETE_ALLOWLIST) {
      expect(entry.startsWith("/")).toBe(true);
      expect(entry).not.toContain("?");
      expect(entry.replace(/\/\*$/, "")).not.toContain("*");
    }
  });
});

function requestTo(path: string, extra?: Record<string, string>): NextRequest {
  const headers = new Headers({ cookie: SIGNED_IN, ...extra });
  return new NextRequest(new Request(`https://reachkit.example${path}`, { headers }));
}

/** What `NextResponse.next({ request: { headers } })` encodes an
 *  overridden request header as, on the way back to Next. */
function forwardedPath(res: Response): string | null {
  return res.headers.get(`x-middleware-request-${GATE_PATH_HEADER}`);
}

describe("src/middleware.ts forwards the path the layout cannot ask for", () => {
  it("an authorised request is served, carrying its own path", async () => {
    const res = await middleware(requestTo("/app"));
    expect(res.status).toBe(200);
    expect(forwardedPath(res)).toBe("/app");
  });

  it.each([...GATED_PATHS, ...WAY_OUT, SETUP_PATH, "/setup/waiting"])(
    "%s is forwarded as itself",
    async (path) => {
      expect(forwardedPath(await middleware(requestTo(path)))).toBe(path);
    }
  );

  it("a client's own claim about the path is overwritten, never trusted", async () => {
    // Without the overwrite this would be the whole gate: send
    // `x-rk-path: /app/settings/account` with a request for `/app` and the
    // allow-list would wave it through.
    const res = await middleware(requestTo("/app", { [GATE_PATH_HEADER]: "/app/settings/account" }));
    expect(forwardedPath(res)).toBe("/app");
  });

  it.each(["/app/settings", "/api/setup"])("a save to %s from a tab opened under another account never reaches its handler, and names the one signed in", async (path) => {
    const res = await middleware(requestTo(path, { [OPENED_FOR_HEADER]: "user-2" }));
    expect([res.status, res.headers.get("x-middleware-next"), res.headers.get(SIGNED_IN_AS_HEADER)]).toEqual([409, null, encodeURIComponent("founder@example.com")]);
    expect((await middleware(requestTo(path, { [OPENED_FOR_HEADER]: "user-1" }))).headers.get("x-middleware-next")).toBe("1");
  });

  it("a signed-out request is still refused, and carries no forwarded path", async () => {
    const res = await middleware(new NextRequest(new Request("https://reachkit.example/app")));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location") ?? "", "https://reachkit.example").pathname).toBe(
      "/signin"
    );
    expect(forwardedPath(res)).toBeNull();
  });
});

describe("every middleware rule matches the path as the CDN routes it, however it is spelled", () => {
  const signedOut = (path: string) => middleware(new NextRequest(new Request(`https://reachkit.example${path}`)));
  it.each([
    ["/ap%70", 307, "/signin"], ["/%61pp", 307, "/signin"], ["/app%5Csettings", 307, "/signin"], ["/ap%70/%FF", 307, "/signin"],
    ["/app/%ZZ", 307, "/signin"], ["/dashb%6Fard", 301, "/app"], ["/hosted-liv%65/h/1/p", 404, null], ["/api/he%61lth", 308, "/api/health"],
  ])("%s answers %i", async (path, status, to) => {
    const res = await signedOut(path);
    expect(res.status).toBe(status);
    if (to !== null) expect(new URL(res.headers.get("location") ?? "").pathname).toBe(to);
  });

  it("finds a nonce route under an encoded spelling", async () => {
    expect((await signedOut("/scan%2Frefused")).headers.get("content-security-policy")).toContain("'nonce-");
  });

  it("a signed-in path the decode leaves outside a header's bytes is still served", async () => {
    expect((await middleware(requestTo("/app/%E2%98%83"))).status).toBe(200);
    expect((await middleware(requestTo("/app/a%0Ab"))).status).toBe(200);
  });
});
