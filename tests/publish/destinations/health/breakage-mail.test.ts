// tests/publish/destinations/health/breakage-mail.test.ts — BUILD §9: one
// mail per breakage, for the customer who has not signed in since it
// broke.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type Row } from "../../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const mail = vi.hoisted(() => ({
  sent: [] as { kind: string; to: string; subject: string; blocks: unknown[] }[],
  result: { sent: true as boolean, id: "mail-1" },
}));

vi.mock("@/lib/mail/send", () => ({
  sendEmail: async (m: { kind: string; to: string; subject: string; blocks: unknown[] }) => {
    mail.sent.push(m);
    return mail.result.sent ? { sent: true, id: mail.result.id } : { sent: false, reason: "vendor" };
  },
}));

const dns = vi.hoisted(() => ({ right: true }));
vi.mock("@/lib/publish/destinations/hosted/hostname", () => ({
  siteEdgeOf: async () => "edge.example.net",
  syncHostname: async () => ({ state: "pending_dns", asked: true, ...(dns.right ? { hold: { why: "securing" } } : { dns: { state: "points_elsewhere" } }) }),
}));

import { env } from "@/lib/config/env";
import { DESTINATION_BREAKAGE_MAIL_DELAY_H, MAIL_TRY_DAYS } from "@/lib/config/constants";
import { owedMails, sendOwedMail } from "@/lib/mail/unsent";
import { issuingLinks, resetLinks } from "../../../account/identity/issuing";
import { addAuthUser, fakeIdentityAuth, newFakeAuth } from "../../../account/identity/fake-auth";
import { checkHealth, sendBreakageMail, storePress } from "@/lib/publish/destinations/health";
import { setIdentityAuth } from "../../../stores";

const HOUR_MS = 3_600_000;
/** The moment every case below is evaluated at. */
const NOW = new Date("2026-09-06T12:00:00.000Z");
/** Exactly 24 hours before `NOW`. */
const BROKE_AT = new Date(NOW.getTime() - DESTINATION_BREAKAGE_MAIL_DELAY_H * HOUR_MS);

function seed(destination: Row = {}, user: Row = {}): void {
  db.seed("sites", [{ id: "site-1", user_id: "user-1", domain: "example.com", publishing_enabled: true }]);
  db.seed("users", [
    { id: "user-1", email: "dana@example.com", first_signed_in_at: null, ...user },
  ]);
  db.seed("destinations", [
    {
      id: "dest-1",
      site_id: "site-1",
      kind: "hosted",
      hostname_state: "live",
      health: "expired",
      health_reason: "unreachable",
      health_changed_at: BROKE_AT.toISOString(),
      broken_mail_sent_at: null,
      last_checked_at: NOW.toISOString(),
      created_at: "2026-09-01T00:00:00.000Z",
      deleted_at: null,
      ...destination,
    },
  ]);
  const auth = newFakeAuth();
  addAuthUser(auth, { id: "user-1", email: "dana@example.com" });
  setIdentityAuth(fakeIdentityAuth(auth));
  db.seed("drafts", [
    { id: "d1", site_id: "site-1", state: "approved", publishable_since: "2026-09-02T00:00:00.000Z" },
    { id: "d2", site_id: "site-1", state: "approved", publishable_since: "2026-09-03T00:00:00.000Z" },
    { id: "d3", site_id: "site-1", state: "failed", publishable_since: "2026-09-04T00:00:00.000Z" },
  ]);
}

beforeEach(() => {
  db.reset();
  setIdentityAuth(fakeIdentityAuth(newFakeAuth()));
  mail.sent.length = 0;
  mail.result = { sent: true, id: "mail-1" };
});

describe("no further mail until it is reconnected and breaks again", () => {
  it("a second evaluation on the following day is not due", async () => {
    seed();
    await sendBreakageMail("site-1", NOW);
    const tomorrow = new Date(NOW.getTime() + 24 * HOUR_MS);
    expect(await sendBreakageMail("site-1", tomorrow)).toEqual({ sent: false, reason: "not-due" });
    expect(mail.sent).toHaveLength(1);
  });

  it("reconnecting and breaking again makes it due once more", async () => {
    seed();
    await sendBreakageMail("site-1", NOW);
    // What a reconnect does to the row: `ok` clears the guard (`writeHealth`).
    const row = db.rows("destinations")[0]!;
    row.health = "ok";
    row.broken_mail_sent_at = null;
    // And it breaks again a week later.
    const later = new Date(NOW.getTime() + 7 * 24 * HOUR_MS);
    row.health = "expired";
    row.health_changed_at = new Date(later.getTime() - 24 * HOUR_MS).toISOString();
    // A second breakage is a second vendor key, so the vendor cannot swallow it as a repeat of the first.
    await sendBreakageMail("site-1", later);
    const [first, second] = mail.sent.map((m) => (m as { event?: string }).event);
    expect(second).not.toBe(first);
  });
});

describe("the send stamps the guard, and only after the mail has gone", () => {
  it("a send that did not go leaves the guard clear, so the next tick asks again", async () => {
    seed();
    mail.result = { sent: false, id: "" };
    expect(await sendBreakageMail("site-1", NOW)).toMatchObject({ sent: false, reason: "vendor" });
    expect(db.rows("destinations")[0]!.broken_mail_sent_at).toBeNull();
    // The retry carries the same vendor key.
    await sendBreakageMail("site-1", NOW);
    expect((mail.sent[1] as { event?: string }).event).toBe((mail.sent[0] as { event?: string }).event);
  });

  it("one that always fails stops at the bound, with its reason stored and one line for the owner", async () => {
    seed();
    mail.result = { sent: false, id: "" };
    vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(NOW);
    await sendBreakageMail("site-1", NOW);
    for (let hour = 1; hour < MAIL_TRY_DAYS * 24 + 5; hour += 1) {
      vi.setSystemTime(NOW.getTime() + hour * 3_600_000);
      for (const read of await owedMails()) await sendOwedMail(read);
    }
    vi.useRealTimers();
    expect(await sendBreakageMail("site-1", NOW)).toEqual({ sent: false, reason: "stopped" });
    expect(mail.sent).toHaveLength(MAIL_TRY_DAYS * 24 + 1);
    const rows = db.rows("ops_events");
    const read = `broken-destination/site-1/${BROKE_AT.toISOString()}`;
    expect(rows.filter((row) => row.kind === "mail_try" && row.read === read && row.code === "vendor")).toHaveLength(MAIL_TRY_DAYS * 24 + 1);
    expect(rows.filter((row) => row.read === "mail-unsent").map((row) => row.code)).toEqual(["site-1 broken-destination:vendor"]);
    expect(await owedMails()).toEqual([]);
  });
});

describe("a destination that never worked raises no breakage, at any age", () => {
  /** A day and an hour past the change, from an owner who last signed in before the row was created. */
  const LATE = new Date(BROKE_AT.getTime() - HOUR_MS).toISOString();
  const SIGNED_IN_BEFORE = { first_signed_in_at: "2026-08-01T00:00:00.000Z" };

  it("(a) a deferred row exactly as setup writes it, before any check has read the site", async () => {
    seed({ hostname_state: "pending_dns", health_reason: null, health_changed_at: LATE }, SIGNED_IN_BEFORE);
    expect(await sendBreakageMail("site-1", NOW)).toEqual({ sent: false, reason: "not-due" });
    expect(mail.sent).toHaveLength(0);
  });
});

describe("the mail's action signs in and lands on Settings › Pages", () => {
  afterEach(resetLinks);

  it("the href is the issuer's link for the owner, asking for /app/settings/pages", async () => {
    seed();
    const asked: string[] = [];
    issuingLinks(() => "user-1", (email) => asked.push(email));
    expect((await sendBreakageMail("site-1", NOW)).sent).toBe(true);
    expect(asked).toEqual(["dana@example.com"]);
    const action = mail.sent[0]!.blocks.find((b) => (b as { block: string }).block === "action") as { href: string };
    const href = new URL(action.href);
    expect(href.searchParams.get("next")).toBe("/app/settings/pages");
    expect(href.searchParams.get("token_hash")).toBe("tok");
  });

  it("no link issued, no mail: the guard stays clear so the next daily run asks again", async () => {
    seed();
    issuingLinks(() => null);
    expect(await sendBreakageMail("site-1", NOW)).toMatchObject({ sent: false, reason: "no-link" });
    expect(mail.sent).toHaveLength(0);
    expect(db.rows("destinations")[0]!.broken_mail_sent_at).toBeNull();
  });
});

describe("a right record whose secure connection never finishes is told to the owner", () => {
  beforeEach(() => {
    dns.right = true;
    vi.useFakeTimers({ toFake: ["Date"] });
    seed({ hostname: "guides.example.com", hostname_state: "pending_dns", health_reason: "dns_unset" });
  });
  afterEach(() => void vi.useRealTimers());

  /** The hourly check, from hour `from` to `to`. */
  async function hourly(from: number, to: number): Promise<void> {
    for (let hour = from; hour <= to; hour += 1) {
      vi.setSystemTime(NOW.getTime() + hour * HOUR_MS);
      await checkHealth("dest-1");
    }
  }

  it("once, a day after the record was right, and never to the customer", async () => {
    await hourly(0, 23);
    expect(mail.sent).toEqual([]);
    await hourly(24, 72);
    expect(mail.sent.map((m) => [m.kind, m.to])).toEqual(env.OWNER_EMAILS.map((to) => ["ops", to]));
  });

  it("a record that turned wrong in between starts a new day", async () => {
    await hourly(0, 20);
    dns.right = false;
    await hourly(21, 21);
    dns.right = true;
    await hourly(22, 45);
    expect(mail.sent).toEqual([]);
    await hourly(46, 60);
    expect(mail.sent).toHaveLength(env.OWNER_EMAILS.length);
  });

  it("a customer's press that finds it wrong, then right again, starts a new day", async () => {
    await hourly(0, 20);
    await storePress("dest-1", { asked: true, dns: { state: "points_elsewhere", target: "old-host.example.net" } });
    await storePress("dest-1", { asked: true, hold: { why: "securing" }, dns: { state: "points_here" } });
    await hourly(21, 43);
    expect(mail.sent).toEqual([]);
    await hourly(44, 60);
    expect(mail.sent).toHaveLength(env.OWNER_EMAILS.length);
  });

  it("an alert no owner address took is tried at the next check", async () => {
    mail.result = { sent: false, id: "" };
    await hourly(0, 24);
    mail.result = { sent: true, id: "mail-1" };
    mail.sent.length = 0;
    await hourly(25, 30);
    expect(mail.sent).toHaveLength(env.OWNER_EMAILS.length);
  });

  it.each([
    ["the owner's own site", () => (db.rows("users")[0]!.email = env.OWNER_EMAILS[0])],
    ["a test site", () => (db.rows("sites")[0]!.is_test = true)],
  ])("%s raises none", async (_name, owned) => {
    owned();
    await hourly(0, 30);
    expect(mail.sent).toEqual([]);
  });
});
