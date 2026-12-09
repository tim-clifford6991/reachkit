// tests/mail/setup/reminders.test.ts — BUILD §4.3, issue #36
//
// Three reminders at 24 / 72 / 168 hours, stopped at send time, each
// carrying a sign-in link that lands on the setup screen — and never one
// before there is an account to sign in to.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import dns from "node:dns";
import path from "node:path";
import { applyEnvFixture } from "../env-fixture";
import { fakeDb, type FakeDb } from "../../scan/deep/fake-db";

applyEnvFixture();

let db: FakeDb = fakeDb();
const sent = vi.fn();

vi.mock("@/lib/db", () => ({
  dbAdmin: () => db.client,
  db: () => db.client,
}));

vi.mock("@/lib/mail/send", () => ({
  sendEmail: (m: unknown) => sent(m),
}));

const {
  REMINDER_OFFSETS_H,
  SETUP_LANDING_PATH,
  dueReminderIndex,
  resetSignInLinkIssuer,
  sendSetupReminder,
  setSignInLinkIssuer,
  sitesDueSetupReminder,
} = await import("../../../src/lib/mail/setup/reminders");
const { SETUP_REMINDER_OFFSETS_H } = await import("../../../src/lib/config/constants");
const { registerSignInLinkIssuer } = await import("../../../src/lib/account/provisioning/sign-in-link");
const { MAIL_KINDS } = await import("../../../src/lib/mail/kinds");

const SITE = "site-1";
const USER = "user-1";
const PAID_AT = new Date(Date.UTC(2026, 8, 1, 9, 0, 0));
const HOUR = 3_600_000;

const REMINDERS_SOURCE = readFileSync(
  path.resolve(import.meta.dirname, "../../../src/lib/mail/setup/reminders.ts"),
  "utf8"
);

function at(hours: number): Date {
  return new Date(PAID_AT.getTime() + hours * HOUR);
}

function site(overrides: Record<string, unknown> = {}) {
  return {
    id: SITE,
    user_id: USER,
    domain: "acme.example",
    created_at: PAID_AT.toISOString(),
    setup_completed_at: null,
    setup_reminders_sent: 0,
    ...overrides,
  };
}

beforeEach(() => {
  sent.mockReset();
  sent.mockResolvedValue({ sent: true, id: "vendor-1" });
  db = fakeDb({ sites: [site()], users: [{ id: USER, email: "founder@example.com" }] });
  setSignInLinkIssuer(async (a) => `https://reachkit.example/signin/token?next=${a.landsOn}`);
  vi.spyOn(dns.promises, "resolveNs").mockRejectedValue(new Error("ENOTFOUND"));
});

/** Setup stamped with a hosted destination still waiting on DNS: the founder who chose "Do this later" (R15). */
function stampedNotLive(): void {
  db.tables.sites![0]!.setup_completed_at = at(1).toISOString();
  db.tables.destinations = [{ id: "dest-1", site_id: SITE, kind: "hosted", health: "expired", deleted_at: null }];
  db.tables.publications = [];
  db.tables.drafts = [];
}

function mailAt(call: number) {
  return sent.mock.calls[call]![0] as {
    blocks: { block: string; text?: string; label?: string; href?: string; vars?: Record<string, string> }[];
  };
}

describe("REQ-025 c6 — three offsets, the last no later than seven days after the payment", () => {
  it("the offsets are the pinned ones, never restated here", () => {
    expect([...REMINDER_OFFSETS_H]).toEqual([...SETUP_REMINDER_OFFSETS_H]);
    expect([...REMINDER_OFFSETS_H]).toEqual([24, 72, 168]);
    expect(REMINDER_OFFSETS_H.at(-1)).toBe(7 * 24);
  });

  it("nothing is due before the first offset", () => {
    for (const hours of [0, 1, 23, 23.9]) {
      expect(dueReminderIndex({ paidAt: PAID_AT, sent: 0, now: at(hours) })).toBeNull();
    }
  });

  it.each([
    [0, 24],
    [1, 72],
    [2, 168],
  ])("reminder %i falls due at %i hours", (index, hours) => {
    expect(dueReminderIndex({ paidAt: PAID_AT, sent: index, now: at(hours - 0.1) })).toBeNull();
    expect(dueReminderIndex({ paidAt: PAID_AT, sent: index, now: at(hours) })).toBe(index);
  });

  it("at most three are ever due, however long a founder leaves it", () => {
    expect(dueReminderIndex({ paidAt: PAID_AT, sent: 3, now: at(10_000) })).toBeNull();
    expect(dueReminderIndex({ paidAt: PAID_AT, sent: 4, now: at(10_000) })).toBeNull();
  });

  it("the column's own check constraint is what bounds it, not this file remembering", () => {
    const migration = readFileSync(
      path.resolve(
        import.meta.dirname,
        "../../../supabase/migrations/20260906130000_sites_setup.sql"
      ),
      "utf8"
    );
    expect(migration).toMatch(/setup_reminders_sent\s*<=\s*3/);
  });
});

describe("REQ-025 c6 — the due-work query, and what it never returns", () => {
  it("returns a founder whose next reminder has fallen due", async () => {
    expect(await sitesDueSetupReminder(at(25))).toEqual([SITE]);
  });

  it("returns nobody before the first offset", async () => {
    expect(await sitesDueSetupReminder(at(23))).toEqual([]);
  });

  it("never returns a founder who has finished setup", async () => {
    db.tables.sites![0]!.setup_completed_at = at(2).toISOString();
    expect(await sitesDueSetupReminder(at(200))).toEqual([]);
  });

  it("never returns a founder who has had all three", async () => {
    db.tables.sites![0]!.setup_reminders_sent = 3;
    expect(await sitesDueSetupReminder(at(10_000))).toEqual([]);
  });
});

describe("REQ-025 c6 — stopped at send time, not at schedule time", () => {
  it.each([
    ["its first page is published", () => db.tables.publications!.push({ id: "p-1", site_id: SITE, published_at: at(71).toISOString() })],
    ["its destination turns ok", () => (db.tables.destinations![0]!.health = "ok")],
  ])("goes live at hour 71 → hour-72 send refused: %s", async (_name, goLive) => {
    stampedNotLive();
    db.tables.sites![0]!.setup_reminders_sent = 1;
    // Due at the moment the tick asked...
    expect(await sitesDueSetupReminder(at(72))).toEqual([SITE]);
    // ...and live before the send ran.
    goLive();

    expect(await sendSetupReminder(SITE, at(72))).toEqual({ sent: false, reason: "live" });
    expect(sent).not.toHaveBeenCalled();
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(1);
  });

  it("mutation check — deciding at schedule time would send it: the row is re-read inside the send", () => {
    const body = REMINDERS_SOURCE.slice(REMINDERS_SOURCE.indexOf("export async function sendSetupReminder"));
    expect(body).toContain("readReminderRow(siteId)");
    expect(body).toContain("dueReminderIndex(");
  });

  it("nothing is scheduled per founder — there is no queue entry to cancel", () => {
    expect(REMINDERS_SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")).not.toMatch(
      /setTimeout|sendJobEvent|scheduleSequence/
    );
  });
});

describe("REQ-025 c6 — a working way back in, or no mail at all", () => {
  it("the reminder carries a sign-in link whose landing path is the setup screen", async () => {
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });

    const mail = sent.mock.calls[0]![0] as { kind: string; blocks: { block: string; href?: string }[] };
    expect(mail.kind).toBe("setup-reminder");
    const action = mail.blocks.find((b) => b.block === "action");
    expect(action?.href).toContain(SETUP_LANDING_PATH);
  });

  it("the landing path is the same literal the setup gate allow-lists", async () => {
    const gate = readFileSync(
      path.resolve(import.meta.dirname, "../../../src/app/(account)/setup/gate.ts"),
      "utf8"
    );
    expect(gate).toContain(`"${SETUP_LANDING_PATH}"`);
  });

  it("a send with no issuable link fails rather than sending — no account to sign in to, no reminder", async () => {
    setSignInLinkIssuer(async () => null);
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: false, reason: "no-link" });
    expect(sent).not.toHaveBeenCalled();
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(0);
  });

  it("an issuer that throws is the same answer, never a mail without a link", async () => {
    setSignInLinkIssuer(async () => {
      throw new Error("auth_links does not exist yet");
    });
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: false, reason: "no-link" });
    expect(sent).not.toHaveBeenCalled();
  });

  it("issue 797 — by default the link is the identity module's, issued to the founder's own account", async () => {
    // The port answered `null` for every founder until #797, so no reminder
    // was ever sent. The default now issues through the sign-in-link port
    // the sign-in mail and the chase use; a double registered there stands
    // in for Supabase Auth, and the identity wiring defers to it.
    const asked: { userId: string; to: string }[] = [];
    registerSignInLinkIssuer(async (a) => {
      asked.push({ userId: a.userId, to: a.to });
      return { issued: true, url: "https://reachkit.example/auth/confirm?token_hash=t", expiresAt: new Date() };
    });
    resetSignInLinkIssuer();
    try {
      expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
      expect(asked).toEqual([{ userId: USER, to: "founder@example.com" }]);
      const mail = sent.mock.calls[0]![0] as { blocks: { block: string; href?: string }[] };
      expect(mail.blocks.find((b) => b.block === "action")?.href).toBe(
        "https://reachkit.example/auth/confirm?token_hash=t&next=%2Fsetup"
      );
    } finally {
      registerSignInLinkIssuer(null);
    }
  });

  it("issue 797 — an identity issuer that cannot issue is still no link and no mail", async () => {
    registerSignInLinkIssuer(async () => ({ issued: false, reason: "vendor" }));
    resetSignInLinkIssuer();
    try {
      expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: false, reason: "no-link" });
      expect(sent).not.toHaveBeenCalled();
    } finally {
      registerSignInLinkIssuer(null);
    }
  });
});

describe("the counter moves only on a send that happened", () => {
  it("a successful send increments it once", async () => {
    await sendSetupReminder(SITE, at(24));
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(1);
    // The second is not yet due.
    expect(await sendSetupReminder(SITE, at(25))).toEqual({ sent: false, reason: "not-due" });
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(1);
  });

  it("a vendor refusal leaves it untouched, so the founder is due again", async () => {
    sent.mockResolvedValue({ sent: false, reason: "vendor" });
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: false, reason: "mail" });
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(0);
  });

  it("all three, in order, and never a fourth", async () => {
    for (const [index, hours] of [...REMINDER_OFFSETS_H].entries()) {
      expect(await sendSetupReminder(SITE, at(hours))).toEqual({ sent: true, index });
    }
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(3);
    expect(await sendSetupReminder(SITE, at(10_000))).toEqual({ sent: false, reason: "not-due" });
    expect(sent).toHaveBeenCalledTimes(3);
  });
});

describe("R15 — a stamped setup is reminded until the first page is live", () => {
  it("stamped but not live is due at 24/72/168h, three at most", async () => {
    stampedNotLive();
    for (const [index, hours] of [...REMINDER_OFFSETS_H].entries()) {
      expect(await sitesDueSetupReminder(at(hours - 0.1))).toEqual([]);
      expect(await sitesDueSetupReminder(at(hours + 0.1))).toEqual([SITE]);
      expect(await sendSetupReminder(SITE, at(hours + 0.1))).toEqual({ sent: true, index });
    }
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(3);
    expect(await sitesDueSetupReminder(at(180))).toEqual([]);
  });

  it("a site stamped long before is not sent its backlog at once", async () => {
    stampedNotLive();
    expect(await sitesDueSetupReminder(at(30 * 24))).toEqual([]);
  });

  it.each([
    ["a published page", () => db.tables.publications!.push({ id: "p-1", site_id: SITE, published_at: at(10).toISOString() })],
    ["a destination with health ok", () => (db.tables.destinations![0]!.health = "ok")],
  ])("live before 24h → none: %s", async (_name, goLive) => {
    stampedNotLive();
    goLive();
    for (const hours of REMINDER_OFFSETS_H) {
      expect(await sitesDueSetupReminder(at(hours))).toEqual([]);
      expect(await sendSetupReminder(SITE, at(hours))).toEqual({ sent: false, reason: "live" });
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([["cancelled_at"], ["deleted_at"]])("stamped then %s set → none", async (column) => {
    stampedNotLive();
    db.tables.users![0]![column] = at(2).toISOString();
    for (const hours of REMINDER_OFFSETS_H) {
      expect(await sendSetupReminder(SITE, at(hours + 0.1))).toEqual({ sent: false, reason: "cancelled" });
    }
    expect(sent).not.toHaveBeenCalled();
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(0);
  });

  it("connect-pending body + landsOn /setup/connect, naming the DNS provider", async () => {
    stampedNotLive();
    db.tables.drafts!.push({ id: "d-1", site_id: SITE, body_md: "# Page" });
    vi.mocked(dns.promises.resolveNs).mockResolvedValue(["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]);
    const landsOn: string[] = [];
    setSignInLinkIssuer(async (a) => (landsOn.push(a.landsOn), "https://reachkit.example/auth/confirm?t=1"));

    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
    expect(landsOn).toEqual(["/setup/connect"]);
    expect(mailAt(0).blocks).toEqual([
      { block: "heading", text: "mail.setupReminder.heading" },
      { block: "paragraph", text: "mail.setupReminder.written" },
      { block: "paragraph", text: "mail.setupReminder.connect", vars: { provider: "Cloudflare" } },
      { block: "action", label: "setup.connect.title", href: "https://reachkit.example/auth/confirm?t=1" },
      { block: "founder", text: "mail.founder.setup" },
    ]);
  });

  it("with no page written and no provider known, only the connect step is asked", async () => {
    stampedNotLive();
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
    expect(mailAt(0).blocks.filter((b) => b.block === "paragraph")).toEqual([
      { block: "paragraph", text: "mail.setupReminder.connectAny" },
    ]);
  });

  it("the default issuer's link asks the confirm route for /setup/connect", async () => {
    stampedNotLive();
    registerSignInLinkIssuer(async () => ({ issued: true, url: "https://reachkit.example/auth/confirm?token_hash=t", expiresAt: new Date() }));
    resetSignInLinkIssuer();
    try {
      await sendSetupReminder(SITE, at(24));
      expect(new URL(mailAt(0).blocks.find((b) => b.block === "action")!.href!).searchParams.get("next")).toBe("/setup/connect");
    } finally {
      registerSignInLinkIssuer(null);
    }
  });

  it("a WordPress site's link lands on Settings › Pages, where WordPress is connected, never the DNS step", async () => {
    stampedNotLive();
    db.tables.destinations = [{ id: "dest-1", site_id: SITE, kind: "wordpress", config: null, health: "expired", health_reason: "never_connected", deleted_at: null }];
    const landsOn: string[] = [];
    setSignInLinkIssuer(async (a) => (landsOn.push(a.landsOn), "https://reachkit.example/auth/confirm?t=1"));

    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
    expect(landsOn).toEqual(["/app/settings/pages"]);
    expect(mailAt(0).blocks.filter((b) => b.block === "paragraph")).toEqual([
      { block: "paragraph", text: "mail.setupReminder.connectAny" },
    ]);
  });
});

describe("the register row this mail is sent under", () => {
  it("`setup-reminder` is registered against §4.3 and is not stoppable", () => {
    expect(MAIL_KINDS["setup-reminder"].occasionsFrom).toBe("§4.3");
    expect(MAIL_KINDS["setup-reminder"].stoppable).toBe(false);
  });
});
