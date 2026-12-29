// tests/account/billing/hosting-end.test.ts — REQ-076 c10, c11
//
// The notice queue, on a fixed clock. What is being asserted is the
// *rule*, not the schedule: BUILD §11's `account/maintenance` tick owns when
// these run, and every case below calls them directly with a `now`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { setBillingStore } from "../../stores";

applyEnvFixture();

const {
  hostingEndNoticesDue,
  hostedServingEndsAt,
  sitesDueHostingEndNotice,
} = await import("@/lib/account/billing");
const { HOSTED_RETENTION_DAYS, HOSTING_END_REMINDER_DAYS } = await import(
  "@/lib/config/constants"
);
const { sendHostingEndNotice } = await import("@/lib/account/billing");
const { winbackDue } = await import("@/lib/mail/retention/rules");
const { hasActiveAccess } = await import("@/lib/account/billing");
const { hasEnded } = await import("@/lib/account/billing/status");
const { account: user, memoryBillingStore, newMemoryBilling, site } = await import("./memory-store");

let state = newMemoryBilling();
const NOW = new Date("2026-09-06T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const days = (n: number) => new Date(NOW.getTime() + n * DAY);

beforeEach(() => {
  state = newMemoryBilling();
  setBillingStore(memoryBillingStore(state));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  setBillingStore(null);
  vi.restoreAllMocks();
});

describe("REQ-076 c11 — the first notice falls due the instant access ends", () => {
  it("due at the instant access ends, and not before", async () => {
    state.sites.push(
      site({ id: "s1", user_id: "u1", owner_paid_through: days(1).toISOString() })
    );
    expect(await hostingEndNoticesDue(NOW)).toEqual([]);

    state.sites[0] = site({
      id: "s1",
      user_id: "u1",
      owner_paid_through: NOW.toISOString(),
    });
    expect(await hostingEndNoticesDue(NOW)).toEqual([
      { siteId: "s1", which: "access_ended" },
    ]);
  });

  it("a lapse with no cancellation is due exactly as a cancellation is", async () => {
    // c11's "however it ends (criterion 8)", and criterion 8 is
    // `paid_through` alone. A query that read `cancelled_at` to decide
    // due-ness would silently exclude the lapsed customer — the one least
    // likely to be watching for the mail.
    state.sites.push(
      site({ id: "lapsed", user_id: "u1", owner_paid_through: days(-1).toISOString() }),
      site({ id: "cancelled", user_id: "u2", owner_paid_through: days(-1).toISOString() })
    );
    const due = await hostingEndNoticesDue(NOW);
    expect(due.map((d) => d.siteId).sort()).toEqual(["cancelled", "lapsed"]);
  });

  it("is not due twice — the stamp is the guard", async () => {
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        hosted_serving_ends_at: days(HOSTED_RETENTION_DAYS - 1).toISOString(),
        hosting_end_notice_at: NOW.toISOString(),
      })
    );
    const due = await hostingEndNoticesDue(NOW);
    expect(due.some((d) => d.which === "access_ended")).toBe(false);
  });

  it("a site with no hosted destination is in neither queue", async () => {
    // Nothing to lose, no day to be told, nothing for the stop to stop.
    state.sites.push(
      site({
        id: "no-hosted",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        hasHostedPages: false,
      })
    );
    expect(await hostingEndNoticesDue(NOW)).toEqual([]);
  });

  it("a deleted account is in neither queue", async () => {
    // REQ-079 c6: deletion takes the pages down at once and carries no
    // notice of a day the customer chose.
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        owner_deleted_at: NOW.toISOString(),
      }),
      site({
        id: "s2",
        user_id: "u2",
        hosted_serving_ends_at: NOW.toISOString(),
        hosting_end_notice_at: NOW.toISOString(),
        hosting_end_reminder_at: NOW.toISOString(),
        owner_deleted_at: NOW.toISOString(),
      })
    );
    expect(await hostingEndNoticesDue(NOW)).toEqual([]);
  });
});

describe("REQ-076 c11 — the reminder falls due HOSTING_END_REMINDER_DAYS before the stop", () => {
  it("not due a day earlier, due on the day", async () => {
    const stopsOn = days(HOSTING_END_REMINDER_DAYS);
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        hosted_serving_ends_at: stopsOn.toISOString(),
        hosting_end_notice_at: days(-1).toISOString(),
      })
    );

    const early = await hostingEndNoticesDue(new Date(NOW.getTime() - DAY));
    expect(early).toEqual([]);

    const due = await hostingEndNoticesDue(NOW);
    expect(due).toEqual([{ siteId: "s1", which: "seven_days" }]);
  });

  it("is not due twice", async () => {
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        hosted_serving_ends_at: days(HOSTING_END_REMINDER_DAYS).toISOString(),
        hosting_end_notice_at: days(-1).toISOString(),
        hosting_end_reminder_at: NOW.toISOString(),
      })
    );
    expect(await hostingEndNoticesDue(NOW)).toEqual([]);
  });
});

describe("REQ-076 c10 — the day serving stops", () => {
  it("the window is HOSTED_RETENTION_DAYS after the paid-through date", async () => {
    const paidThrough = days(-1);
    const unstamped = site({
      id: "s1",
      user_id: "u1",
      owner_paid_through: paidThrough.toISOString(),
    });
    expect(hostedServingEndsAt(unstamped).getTime()).toBe(
      paidThrough.getTime() + HOSTED_RETENTION_DAYS * DAY
    );
  });

  it("a stamped window is read back, never recomputed", async () => {
    // The day the customer was told is the day that is enforced.
    const told = days(3);
    const stamped = site({
      id: "s1",
      user_id: "u1",
      owner_paid_through: days(-1).toISOString(),
      hosted_serving_ends_at: told.toISOString(),
    });
    expect(hostedServingEndsAt(stamped).getTime()).toBe(told.getTime());
  });

  it("the tick's queue is site ids, deduplicated", async () => {
    // A site can be due both notices in one tick only if it were never
    // stamped; the tick hands over an id and the send re-derives which.
    state.sites.push(
      site({ id: "s1", user_id: "u1", owner_paid_through: days(-1).toISOString() })
    );
    expect(await sitesDueHostingEndNotice(NOW)).toEqual(["s1"]);
  });
});

describe("the owner's own account never lapses", () => {
  const ended = days(-HOSTED_RETENTION_DAYS - 1);

  it("is in neither queue, and is sent no access-ended, reminder or come-back mail; a customer's is", async () => {
    for (const [owner_email, due] of [["Owner@Example.com", false], ["founder@bakery.example", true]] as const) {
      state = newMemoryBilling();
      setBillingStore(memoryBillingStore(state));
      const lapsed = { user_id: "u1", owner_email, owner_paid_through: ended.toISOString() };
      const told = { hosted_serving_ends_at: days(-1).toISOString(), hosting_end_notice_at: ended.toISOString() };
      state.sites.push(
        site({ id: "unstamped", ...lapsed }),
        site({ id: "told-once", ...lapsed, ...told }),
        site({ id: "told-twice", ...lapsed, ...told, hosting_end_reminder_at: days(-7).toISOString() })
      );
      expect(await hostingEndNoticesDue(NOW), owner_email).toHaveLength(due ? 2 : 0);
      if (!due) {
        for (const id of ["unstamped", "told-once"]) expect(await sendHostingEndNotice(id)).toEqual({ sent: false, because: "not_due" });
        expect(state.sites[0]?.hosted_serving_ends_at).toBeNull();
      }
      const account = {
        id: "u1", email: owner_email, paidThrough: ended, cancelledAt: ended, deletedAt: null,
        access: user({ id: "u1", email: owner_email, plan_status: "canceled", paid_through: ended.toISOString() }),
        cancellationMailedAt: ended, winbackSentAt: null,
      };
      expect(winbackDue({ account, now: NOW }), owner_email).toBe(due);
    }
  });
});

describe("access has ended is one rule for the gate, the plan's state, the hosting notice and the win-back", () => {
  // A past-due account is unpaid, but Stripe still charges it: no notice goes and nothing may replace its subscription.
  it.each([
    ["canceled, term over", { plan_status: "canceled", cancelled_at: "x" }, -40, { gate: false, over: true, notice: true, winback: true }],
    ["canceled, paid month left", { plan_status: "canceled", cancelled_at: "x" }, 1, { gate: true, over: false, notice: false, winback: false }],
    ["past due", { plan_status: "past_due" }, -40, { gate: false, over: false, notice: false, winback: false }],
    ["past due, cancelled", { plan_status: "past_due", cancelled_at: "x" }, -40, { gate: false, over: false, notice: false, winback: true }],
    ["active, still collecting", {}, -6, { gate: true, over: false, notice: false, winback: false }],
    ["active, not collected in time", {}, -7, { gate: false, over: false, notice: true, winback: false }],
    ["active, cancelled, day passed", { cancelled_at: "x" }, -1, { gate: false, over: false, notice: false, winback: false }],
    ["owner", { plan_status: "canceled", cancelled_at: "x", email: "Owner@Example.com" }, -40, { gate: true, over: false, notice: false, winback: false }],
  ] as const)("%s", async (_name, facts, through, expected) => {
    vi.useFakeTimers({ now: NOW });
    const cancelled = "cancelled_at" in facts ? days(-41) : null;
    const row = user({ id: "u1", ...facts, cancelled_at: cancelled?.toISOString() ?? null, paid_through: days(through).toISOString() });
    state.users.push(row);
    state.sites.push(site({ id: "s1", user_id: "u1" }));
    const account = {
      id: "u1", email: row.email, access: row, paidThrough: days(through), cancelledAt: cancelled, deletedAt: null,
      cancellationMailedAt: cancelled, winbackSentAt: null,
    };
    expect({
      gate: await hasActiveAccess("s1"),
      over: hasEnded(row, NOW),
      notice: (await hostingEndNoticesDue(NOW)).length > 0,
      winback: winbackDue({ account, now: NOW }),
    }).toEqual(expected);
    vi.useRealTimers();
  });
});
