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

import { DESTINATION_BREAKAGE_MAIL_DELAY_H, MAIL_TRY_DAYS } from "@/lib/config/constants";
import { owedMails, sendOwedMail } from "@/lib/mail/unsent";
import { setIdentityAuth } from "@/lib/account/identity/auth";
import { issuingLinks, resetLinks } from "../../../account/identity/issuing";
import { addAuthUser, fakeIdentityAuth, newFakeAuth } from "../../../account/identity/fake-auth";
import { sendBreakageMail } from "@/lib/publish/destinations/health";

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
  it("one `account` mail, to the site's owner, carrying the held count", async () => {
    seed();
    const outcome = await sendBreakageMail("site-1", NOW);
    expect(outcome).toEqual({ sent: true, destinationId: "dest-1", held: 3 });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ kind: "account", to: "dana@example.com" });
  });

  it("the mail is built from keys and blocks: a subject key, a body, the count, an action and a way to reach a person", async () => {
    seed();
    await sendBreakageMail("site-1", NOW);
    const sent = mail.sent[0]!;
    expect(sent.subject).toBe("mail.account.destinationBroken.subject");
    expect(sent.blocks.map((b) => (b as { block: string }).block)).toEqual([
      "pill", "heading",
      "stats", "paragraph",
      "action", "notice",
    ]);
  });

  it("the guard is stamped after a send that went", async () => {
    seed();
    await sendBreakageMail("site-1", NOW);
    expect(db.rows("destinations")[0]!.broken_mail_sent_at).toBe(NOW.toISOString());
  });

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

  it("it never throws: the daily loop it rides must not lose tomorrow's page to a mail that failed", async () => {
    db.reset();
    await expect(sendBreakageMail("site-1", NOW)).resolves.toEqual({
      sent: false,
      reason: "not-due",
    });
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
