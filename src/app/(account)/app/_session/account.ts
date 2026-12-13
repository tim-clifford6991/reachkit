// BUILD §4.4, §4.5, §4.6, §13 — the one place a `/app` surface learns whose
// account it is.
//
// `currentSession()` (§13, `src/lib/account/identity/session.ts`) has
// existed since #137; the shell, Overview, the calendar and the draft view
// were all written before it and each carried its own stand-in. This
// module is the one seam that replaces all four, so the four surfaces
// cannot come to disagree about which customer they are drawing — and so
// there is one place to read to know how the answer is reached.
//
// **One read per request.** `React.cache` memoises the whole resolution:
// the layout and the screen each ask, and one signed-token check, one
// `users` read with its site embedded serves all of them. A Server Function
// that writes asks with `"write"`, which has Supabase check the user afresh.
//
// **Two refusals, and they are different facts.** No session at all is
// §4.3's refusal: back to `/signin`, saying nothing about whether an
// account or a payment exists (REQ-020 c5). A session whose account has no
// site row yet is not signed out — it is a customer who has paid and not
// finished setup — and it belongs at `/setup`, which is where
// `src/middleware.ts`'s setup gate already sends it. Answering `/signin`
// for that would sign a paying customer out of their own account.
//
// **The reserved fixture account is decided here and nowhere else.**
// DECISIONS 2026-09-06: "`*.example.com` fixtures answer only for reserved
// names." `example.com` is IANA-reserved and can never be a customer's
// domain, so "the fixture answers only for the reserved account" is a fact
// about the name rather than a flag somebody has to remember to unset. Each
// surface asks `isReservedFixtureAccount()` and branches once; no surface
// re-derives the rule.
import { cache } from "react";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { FIXTURE_DOMAIN, FIXTURE_SHELL_FACTS } from "../_shell/fixture";

/** The reserved fixture account's domain. Imported from the shell's own
 *  fixture so that the name has one spelling in the product; this module
 *  is the only production-path reader of it, and it reads the *name*, never
 *  the facts hung on it. */
export const RESERVED_FIXTURE_DOMAIN = FIXTURE_DOMAIN;

/** Everything a `/app` surface may know about who is asking. Five members
 *  and no sixth: there is nowhere on this shape for a credential, an email
 *  address or a billing fact to live. */
export interface AppAccount {
  userId: string;
  siteId: string;
  domain: string;
  /** When the site was created. §4.4 counts "Week n" from here. */
  createdAt: Date;
  /** REQ-073 c1's stated zone, or `null` where the customer has not stated
   *  one. Nullable by design — no read path falls back to the server's. */
  timeZone: string | null;
  mode: "autopilot";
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

/** The seam. Answers who is asking, from Supabase's session and one site
 *  read. Replaceable in tests through `setAppAccountReader`, which is the
 *  only door: no surface reads the cookie itself. */
export type AppAccountReader = (check: SessionCheck) => Promise<AppAccountResult>;

const fromSession: AppAccountReader = async (check) => {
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
  // A site the account does not own is not this account's site.
  if (row === null || row.user_id !== session.userId) {
    return { ok: false, because: "no_site" };
  }

  // SPEC §8 (#569): an /app visit ends an idle spell, as a sign-in does.
  // At most one write an hour, written after the response so the screen
  // never waits on it; `after` itself throws outside a request.
  const userId = session.userId;
  const seenAt = new Date();
  const unrecorded = (error: unknown): void => {
    console.warn(JSON.stringify({ event: "retention_seen_unrecorded", detail: String(error) }));
  };
  try {
    after(async () => {
      try {
        const { recordAccountSeen } = await import("./store");
        await recordAccountSeen(userId, seenAt);
      } catch (error) {
        unrecorded(error);
      }
    });
  } catch (error) {
    unrecorded(error);
  }

  return {
    ok: true,
    account: {
      userId: session.userId,
      siteId: row.id,
      domain: row.domain,
      createdAt: new Date(row.created_at),
      timeZone: row.timezone,
      // Autopilot only: a stored `copilot` is read as autopilot (issue 1337).
      mode: "autopilot",
    },
  };
};

/** The nil UUID: no `users` row holds it, so every email, billing,
 *  notification and owner read keyed on the demo's user finds nothing. */
const DEMO_USER_ID = "00000000-0000-0000-0000-000000000000";

const FIXTURE_DEMO: AppAccount = Object.freeze({
  userId: DEMO_USER_ID,
  siteId: DEMO_USER_ID,
  domain: RESERVED_FIXTURE_DOMAIN,
  createdAt: FIXTURE_SHELL_FACTS.firstDueOn,
  timeZone: FIXTURE_SHELL_FACTS.timeZone,
  mode: "autopilot",
});

/** ReachKit's own account, read-only: the `DEMO_DOMAIN` site, else the
 *  reserved fixture. No session, no visit stamp. */
export async function demoAccount(): Promise<AppAccountResult> {
  // Read raw first so an unbound build never parses every binding (see `fromSession`).
  if (process.env.DEMO_DOMAIN === undefined) return { ok: true, account: FIXTURE_DEMO };
  const [{ env }, { demoSite }] = await Promise.all([import("@/lib/config/env"), import("./store")]);
  const row = env.DEMO_DOMAIN === undefined ? null : await demoSite(env.DEMO_DOMAIN);
  if (row === null) {
    console.warn(JSON.stringify({ event: "demo_site_unread", domain: env.DEMO_DOMAIN }));
    return { ok: true, account: FIXTURE_DEMO };
  }
  return {
    ok: true,
    account: {
      userId: DEMO_USER_ID,
      siteId: row.id,
      domain: row.domain,
      createdAt: new Date(row.created_at),
      timeZone: row.timezone,
      mode: "autopilot",
    },
  };
}

// Per render, never module state, so one visitor's demo cannot reach another request.
const demoRender = cache((): { on: boolean } => ({ on: false }));

/** Draws this render as the demo account. Writes never consult it. */
export function enterDemo(): void {
  demoRender().on = true;
}

/** Whether this render draws the demo account. */
export function inDemo(): boolean {
  return demoRender().on;
}

let reader: AppAccountReader = fromSession;

/** The one door in, for suites. `null` restores the real reader, which is
 *  what stops a suite that registered an account from leaking one into the
 *  next. */
export function setAppAccountReader(next: AppAccountReader | null): void {
  reader = next ?? fromSession;
}

/** Who is asking, or why not. Request-cached, so every surface on one
 *  render resolves the same account without asking twice. */
export const appAccount = cache(async function appAccount(): Promise<AppAccountResult> {
  return demoRender().on ? demoAccount() : reader("page");
});

/** Who is asking a Server Function that writes, with Supabase checking the
 *  user afresh. Never cached: the write is the request's one ask. */
export async function appAccountForWrite(): Promise<AppAccountResult> {
  return reader("write");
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
 * The account, with a stated time zone.
 *
 * REQ-073 c1 forbids a zone the customer never stated, and no read path
 * falls back to the server's — so a screen that draws dates asks for this
 * and a site with no zone is sent away rather than drawn in one nobody
 * chose. Every date the shell, the calendar and Overview state is
 * site-local, so all three ask this one.
 *
 * Where it is sent is `redirectForMissingZone`'s, below.
 */
export async function requireSetUpAccount(check: SessionCheck = "page"): Promise<AppAccount & { timeZone: string }> {
  const account = await requireAppAccount(check);
  if (account.timeZone === null) return redirectForMissingZone();
  return { ...account, timeZone: account.timeZone };
}

/**
 * Leaves a screen that cannot be drawn without a zone (#753).
 *
 * This used to be `redirect("/setup")`, and a founder who had finished
 * setup was sent straight back to `/app` from there — forever. The
 * destination is now `zoneRedirectFor`'s, the one policy beside the setup
 * gate's own, so the two cannot disagree: `/setup` only while setup is
 * unfinished, and otherwise `/setup/zone`, which explains and waits for the
 * browser to report its zone.
 *
 * The setup state is imported at the call for the reason `fromSession`
 * defers its imports: it reaches `@/lib/db`.
 */
export async function redirectForMissingZone(): Promise<never> {
  const [{ readSetupGateState }, { zoneRedirectFor }] = await Promise.all([
    import("../../setup/gate-state"),
    import("../../setup/gate"),
  ]);
  redirect(zoneRedirectFor(await readSetupGateState()));
}

/** Whether this account is the reserved fixture account — the one account
 *  whose surfaces are drawn from `fixture.ts`. A customer can never hold
 *  this name (IANA-reserved), so no real site can reach a fixture through
 *  it. */
export function isReservedFixtureAccount(account: AppAccount): boolean {
  return account.domain === RESERVED_FIXTURE_DOMAIN;
}

/** The live demo's account: no `users` row holds its user, so nothing keyed on it may be read. */
export function isDemoAccount(account: AppAccount): boolean {
  return account.userId === DEMO_USER_ID;
}
