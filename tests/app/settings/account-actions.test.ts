// tests/app/settings/account-actions.test.ts — BUILD §4.7 · §13, issues #134, #468
//
// The three Server Functions behind the account card, against the **real**
// identity seam: the memory store and the Supabase Auth double the identity
// suites drive, the mail seam doubled at its own boundary, and a cookie jar
// standing in for the request's. Nothing about what an address change *is* is re-asserted here
// (`tests/account/identity/email-change.test.ts` owns that) — what this
// file holds is that the surface reaches it, hands it the **session's** own
// account and not a stand-in, and reports back exactly what it answered.
//
// The case that discriminates hardest is the last one in the first block: a
// wiring that passed `FIXTURE_USER_ID` — the id every other read on this
// screen still falls back to — would pass every "an address change works"
// assertion here and change the wrong account's address in production.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { sendCalls, sendMock, sendOutcome } from "../../account/send-mock";
import { fakeDb, site } from "../../market/changes/harness";
import { setIdentityAuth, setIdentityStore, setSiteLocaleStore } from "../../stores";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());

/** One cookie jar per test, standing in for the request's — the same double
 *  `tests/account/identity/session.test.ts` uses, for the same reason. */
const jar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    // A cookie written empty or with `maxAge: 0` is a cleared one, as a
    // browser treats it.
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (value === "" || options?.maxAge === 0) jar.delete(name);
      else jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));

const revalidated: string[] = [];
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => {
    revalidated.push(path);
  },
}));

/** `redirect()` throws by design — that is how it interrupts a Server
 *  Function — so the double throws too, carrying the destination. A test
 *  that let it return would assert nothing about a function whose whole
 *  behaviour is not to continue. */
class Redirected extends Error {
  constructor(readonly to: string) {
    super(`redirect:${to}`);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));

const { SIGNIN_PATH } = await import("@/lib/account/identity/addresses");
const {
  FAKE_AUTH_COOKIE: SESSION_COOKIE_NAME,
  addAuthUser,
  fakeIdentityAuth,
  newFakeAuth,
  signedInCookie,
} = await import("../../account/identity/fake-auth");
const { accountCard } = await import("@/lib/account/identity/email-change");
const { addAccount, memoryIdentityStore, newMemoryIdentity } = await import(
  "../../account/identity/memory-store"
);
const { NEW_EMAIL_FIELD } = await import(
  "@/app/(account)/app/settings/account-state"
);
const { beginEmailChangeAction, signOutAction } = await import(
  "@/app/(account)/app/settings/account-actions"
);

let state = newMemoryIdentity();
let auth = newFakeAuth();

beforeEach(() => {
  jar.clear();
  revalidated.length = 0;
  state = newMemoryIdentity();
  auth = newFakeAuth();
  setIdentityStore(memoryIdentityStore(state));
  setIdentityAuth(fakeIdentityAuth(auth));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };
});

/** This browser signed in as `userId`: a Supabase session in the jar, for
 *  an `auth.users` row whose id the account carries (#468). */
function signIn(userId: string): void {
  const row = state.users.find((u) => u.id === userId);
  if (row !== undefined && !auth.users.some((u) => u.id === userId)) {
    addAuthUser(auth, { id: userId, email: row.email });
  }
  const [, token] = signedInCookie(auth, userId).split("=") as [string, string];
  jar.set(SESSION_COOKIE_NAME, token);
}

function submit(address: string): FormData {
  const form = new FormData();
  form.set(NEW_EMAIL_FIELD, address);
  return form;
}

// ── REQ-077 c5 — sign out ─────────────────────────────────────────────────

describe('REQ-077 c5 — "that session ends and returning requires a fresh sign-in link"', () => {
  it("ends the session for real and hands the browser to the sign-in screen", async () => {
    const user = addAccount(state, { email: "founder@example.com" });
    signIn(user.id);

    expect(await signOutAction()).toEqual({ done: "elsewhere", href: SIGNIN_PATH });
    // The cookie is gone and Supabase has revoked the session behind it —
    // this one, and no other device's.
    expect(jar.has(SESSION_COOKIE_NAME)).toBe(false);
    expect(auth.sessions.every((s) => s.revoked)).toBe(true);
    expect(auth.signOuts).toEqual([]);
  });

  it("it is the one destination the whole screen refuses to, so no press means two things", async () => {
    // The three billing controls answer `{ elsewhere, /signin }` with no
    // session and the two form actions redirect there; this asserts
    // sign-out agrees, rather than each control choosing its own way out.
    const user = addAccount(state, { email: "founder@example.com" });
    signIn(user.id);
    const withSession = await signOutAction();
    const without = await signOutAction();
    expect(withSession).toEqual(without);
    expect(withSession).toEqual({ done: "elsewhere", href: SIGNIN_PATH });
  });
});

describe("REQ-077 c2 — the change is made to the session's own account", () => {
  it("changes the account the *session* names, never the screen's fixture stand-in", async () => {
    const mine = addAccount(state, { email: "mine@example.com" });
    const theirs = addAccount(state, { email: "theirs@example.com" });
    signIn(mine.id);

    expect(await beginEmailChangeAction(submit("not an address"))).toBe("settings.account.email-invalid");
    expect(await beginEmailChangeAction(submit("new@example.com"))).toBeNull();

    expect((await accountCard(mine.id))?.pending?.email).toBe("new@example.com");
    expect((await accountCard(theirs.id))?.pending).toBeNull();
  });
});

// A setting whose read failed is unread, so its card offers no save over the customer's own.
const failing = vi.hoisted(() => ({ column: "" }));
const db = fakeDb();
const client = {
  from: (table: string) => {
    const query = (db.client as { from(name: string): { select(columns: string): unknown } }).from(table);
    const failed = { eq: () => failed, limit: async () => ({ data: null, error: { message: "timeout" } }) };
    return { ...query, select: (columns: string) => (table === "sites" && columns.startsWith(failing.column) ? failed : query.select(columns)) };
  },
};
vi.mock("@/lib/db", () => ({ dbAdmin: () => client, db: () => client }));

const { readLiveSettingsFacts } = await import("@/app/(account)/app/settings/store");
const { assembleSettings, readsLanded } = await import("@/app/(account)/app/settings/model");

it.each([["locale", "country, language"], ["writingVoice", "writing_voice"]] as const)("a failed read of %s offers no save and stores nothing", async (read, column) => {
  setSiteLocaleStore(null);
  db.seed("sites", [site({ country: "DE", language: "de", writing_voice: "guide" })]);
  const settings = async () => assembleSettings(await readLiveSettingsFacts({ siteId: "site-1", userId: "user-1", domain: "acme.test", timeZone: "UTC" } as Parameters<typeof readLiveSettingsFacts>[0]));
  failing.column = "none";
  const landed = readsLanded(await settings(), read);
  expect([landed.locale.current, landed.voice.writing]).toEqual(["DE/de", "guide"]);
  failing.column = column;
  const unread = await settings();
  expect(() => readsLanded(unread, read)).toThrow(read);
  expect(db.writes).toEqual([]);
});
