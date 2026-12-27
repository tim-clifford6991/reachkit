// tests/mail/setup/reminders.test.ts — BUILD §4.3, issue #36
//
// Three reminders at 24 / 72 / 168 hours, stopped at send time, each
// carrying a sign-in link that lands on the setup screen — and never one
// before there is an account to sign in to.
import { beforeEach, describe, expect, it, vi } from "vitest";
import dns from "node:dns";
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

/** The sign-in link each send asks identity for; `null` is the real issuer. */
type Issue = typeof import("../../../src/lib/account/identity/links").signInLinkTo;
const issue: { now: Issue | null } = { now: null };
vi.mock(import("../../../src/lib/account/identity/links"), async (original) => {
  const real = await original();
  return { ...real, signInLinkTo: (a) => (issue.now ?? real.signInLinkTo)(a) };
});

const { SETUP_REMINDER_OFFSETS_H } = await import("../../../src/lib/config/constants");
const {
  dueReminderIndex,
  sendSetupReminder,
  sitesDueSetupReminder,
} = await import("../../../src/lib/mail/setup/reminders");
const { issuingLinks, resetLinks } = await import("../../account/identity/issuing");

const SITE = "site-1";
const USER = "user-1";
const PAID_AT = new Date(Date.UTC(2026, 8, 1, 9, 0, 0));
const HOUR = 3_600_000;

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
  issue.now = async (a) => `https://reachkit.example/signin/token?next=${a.landsOn}`;
  vi.spyOn(dns.promises, "resolveNs").mockRejectedValue(new Error("ENOTFOUND"));
});

/** Setup stamped with a hosted destination still waiting on DNS: the founder who chose "Do this later" (R15). */
function stampedNotLive(): void {
  db.tables.sites![0]!.setup_completed_at = at(1).toISOString();
  db.tables.destinations = [{ id: "dest-1", site_id: SITE, kind: "hosted", hostname: "content.acme.example", hostname_state: "pending_dns", health: "expired", deleted_at: null }];
  db.tables.publications = [];
  db.tables.drafts = [];
}

function mailAt(call: number) {
  return sent.mock.calls[call]![0] as {
    blocks: { block: string; text?: string; label?: string; href?: string; vars?: Record<string, string> }[];
  };
}

describe("REQ-025 c6 — three offsets, the last no later than seven days after the payment", () => {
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

});

describe("issue 797 — the identity module issues the reminder's link", () => {
  it("issue 797 — by default the link is the identity module's, issued to the founder's own account", async () => {
    // The port answered `null` for every founder until #797, so no reminder
    // was ever sent.
    const asked: string[] = [];
    issuingLinks(() => USER, (email) => asked.push(email));
    issue.now = null;
    try {
      expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
      expect(asked).toEqual(["founder@example.com"]);
      const mail = sent.mock.calls[0]![0] as { blocks: { block: string; href?: string }[] };
      expect(mail.blocks.find((b) => b.block === "action")?.href).toMatch(/\/auth\/confirm\?token_hash=tok&type=magiclink&next=%2Fsetup$/);
    } finally {
      resetLinks();
    }
  });

  it("issue 797 — an identity issuer that cannot issue is still no link and no mail", async () => {
    issuingLinks(() => null);
    issue.now = null;
    try {
      expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: false, reason: "no-link" });
      expect(sent).not.toHaveBeenCalled();
    } finally {
      resetLinks();
    }
  });
});

describe("R15 — a stamped setup is reminded until the first page is live", () => {
  it("stamped but not live is due at 24/72/168h, three at most", async () => {
    stampedNotLive();
    for (const [index, hours] of [...SETUP_REMINDER_OFFSETS_H].entries()) {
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
    ["its line is right and the secure connection is being made", () => (db.tables.destinations![0]!.health_reason = "unreachable")],
  ])("live before 24h → none: %s", async (_name, goLive) => {
    stampedNotLive();
    goLive();
    for (const hours of SETUP_REMINDER_OFFSETS_H) {
      expect(await sitesDueSetupReminder(at(hours))).toEqual([]);
      expect(await sendSetupReminder(SITE, at(hours))).toEqual({ sent: false, reason: "live" });
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([["cancelled_at"], ["deleted_at"]])("stamped then %s set → none", async (column) => {
    stampedNotLive();
    db.tables.users![0]![column] = at(2).toISOString();
    for (const hours of SETUP_REMINDER_OFFSETS_H) {
      expect(await sendSetupReminder(SITE, at(hours + 0.1))).toEqual({ sent: false, reason: "cancelled" });
    }
    expect(sent).not.toHaveBeenCalled();
    expect(db.tables.sites![0]!.setup_reminders_sent).toBe(0);
  });

  it("connect-pending body + landsOn /setup/connect, carrying the record at the DNS provider", async () => {
    stampedNotLive();
    db.tables.drafts!.push({ id: "d-1", site_id: SITE, body_md: "# Page" });
    vi.mocked(dns.promises.resolveNs).mockResolvedValue(["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]);
    const landsOn: string[] = [];
    issue.now = async (a) => (landsOn.push(a.landsOn), "https://reachkit.example/auth/confirm?t=1");

    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
    expect(landsOn).toEqual(["/setup/connect"]);
    expect(mailAt(0).blocks).toEqual([
      { block: "heading", text: "mail.setupReminder.line.heading" },
      { block: "paragraph", text: "mail.setupReminder.written" },
      { block: "heading", level: 2, text: "setup.connect.record.title", vars: { provider: "Cloudflare" } },
      { block: "facts", items: expect.arrayContaining([expect.objectContaining({ value: "content" }), expect.objectContaining({ value: "DNS only" })]) },
      { block: "paragraph", text: "setup.destination.dnsProxy", tone: "quiet" },
      { block: "paragraph", text: "setup.connect.safe", vars: { host: "content.acme.example" } },
      { block: "action", label: "setup.connect.title", href: "https://reachkit.example/auth/confirm?t=1" },
      { block: "paragraph", text: "mail.signsIn", tone: "quiet" },
      { block: "founder", text: "mail.founder.setup" },
    ]);
  });

  it("a line that turns out wrong after the reminders it was spared sends one mail, not the missed ones", async () => {
    stampedNotLive();
    const host = db.tables.destinations![0]!;
    host.health_reason = "unreachable";
    for (const hours of [25, 73, 169.9]) expect(await sendSetupReminder(SITE, at(hours))).toEqual({ sent: false, reason: "live" });
    host.health_reason = "dns_elsewhere";
    for (const hours of [170, 170.25, 170.5]) await sendSetupReminder(SITE, at(hours));
    expect([sent.mock.calls.length, await sitesDueSetupReminder(at(171))]).toEqual([1, []]);
  });

  it("once its address was live, no record is asked for again", async () => {
    stampedNotLive();
    db.tables.destinations![0]!.hostname_state = "live";
    expect(await sendSetupReminder(SITE, at(24))).toEqual({ sent: true, index: 0 });
    expect(mailAt(0).blocks.filter((b) => b.block === "paragraph")).toEqual([
      { block: "paragraph", text: "mail.setupReminder.connectAny" },
      { block: "paragraph", text: "mail.signsIn", tone: "quiet" },
    ]);
  });

  it("the default issuer's link asks the confirm route for /setup/connect", async () => {
    stampedNotLive();
    issuingLinks(() => USER);
    issue.now = null;
    try {
      await sendSetupReminder(SITE, at(24));
      expect(new URL(mailAt(0).blocks.find((b) => b.block === "action")!.href!).searchParams.get("next")).toBe("/setup/connect");
    } finally {
      resetLinks();
    }
  });
});
