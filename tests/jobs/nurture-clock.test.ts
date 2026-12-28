// tests/jobs/nurture-clock.test.ts — BUILD §11 · §12, issue #182
//
// The clock, end to end: the `lead/nurture` job, the real engine seam and
// the real sweep, over the lead store in memory. `tests/jobs/definitions.test.ts`
// asserts the wiring against a recorded double — that the tick hands its own
// clock to `advanceDueSequences` and maps what it answers. This file asserts
// the thing that made the ruling: that running that tick on the hour puts the
// touches at `NURTURE_H`'s offsets, and that running it again puts out
// nothing.
//
// **Nothing here is mocked above the send seam.** The job, `engine.ts`,
// `advanceSequences`, `advanceLead` and the store are all the real ones, so
// a wiring that reached the sweep with the wrong clock fails here rather
// than passing against a double that agrees with it.
//
// The offsets are read from `NURTURE_H` and never written down: a test that
// hard-coded 24/72/168 would keep passing on the day the pin changed and the
// product stopped matching it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubEnv } from "./env-fixture";
import { blankLead, memoryStore, notedState, type MemoryState } from "../mail/leads/memory-store";
import { sendCalls, sendMock, sendOutcome } from "../mail/leads/send-mock";
import { setAccountStore, setLeadStore, setOfferStore, setStripe } from "../stores";

stubEnv(false);

vi.mock("@/lib/mail/send", () => sendMock());
/** The free first page the lead's scan holds; each test that needs one sets it. */
const { free } = vi.hoisted(() => ({ free: { page: null as unknown } }));
/** The switch is on; the websites a customer holds, as the real check reads them. */
const { held } = vi.hoisted(() => ({ held: new Set<string>() }));
vi.mock("@/lib/mail/leads/passed", async (original) => ({ ...(await original<object>()), isPaused: () => false }));
vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const sites = { select: () => ({ eq: (_column: string, domain: string) => ({ limit: async () => ({ data: held.has(domain) ? [{ id: "site-1" }] : [], error: null }) }) }) };
  return { ...real, dbAdmin: () => ({ from: (table: string) => (table === "sites" ? sites : real.dbAdmin().from(table as never)) }) };
});
vi.mock("@/lib/free-page/store", async (original) => ({ ...(await original<object>()), finishedPage: async () => free.page }));

const { jobs } = await import("@/jobs");
type JobDefinition = (typeof jobs)[number];
const { lastSellingAt } = await import("@/lib/mail/leads/deadline");
const { LAST_HOURS_MS, NURTURE_H, NURTURE_MAX_TOUCHES } = await import("@/lib/config/constants");

const MS_PER_HOUR = 3_600_000;
const DAY_MS = 24 * MS_PER_HOUR;
const STARTED = new Date("2026-09-07T09:00:00.000Z");

function definition(): JobDefinition {
  const found = jobs.find((job) => job.id === "lead/nurture");
  if (found === undefined) throw new Error("no lead/nurture definition");
  return found;
}

let state: MemoryState;

/** The instant `hours` after the sequence began, on the hour — which is
 *  when this job's own trigger fires. */
function at(hours: number): Date {
  return new Date(STARTED.getTime() + hours * MS_PER_HOUR);
}

/** One tick. The platform hands `now`; the job reads no clock of its own. */
async function tick(now: Date): Promise<{ outcome: string }> {
  return (await definition().run({ data: {}, now })) as { outcome: string };
}

/** A sequence already released and waiting on its first touch — the state
 *  `release()` leaves behind, written directly so this file's subject is the
 *  touches and not the release. */
function running(over: Record<string, unknown> = {}): void {
  state.leads = [
    blankLead({
      id: "lead-1",
      email: "anna@example.com",
      domain: "acme.com",
      sequence_state: "running",
      sequence_started_at: STARTED.toISOString(),
      page_delivered_at: STARTED.toISOString(),
      first_page_state: "sent",
      touch_count: 0,
      next_touch_at: at(NURTURE_H[0]!).toISOString(),
      ...over,
    }),
  ];
}

function lead(): Record<string, unknown> {
  const row = state.leads[0];
  if (row === undefined) throw new Error("no lead row");
  return row as unknown as Record<string, unknown>;
}

beforeEach(() => {
  // No checkout was opened: a Stripe this suite cannot reach would fail the run.
  setStripe({ checkout: { sessions: { list: async () => ({ data: [], has_more: false }) } } } as never);
  state = notedState();
  setLeadStore(memoryStore(state));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  setLeadStore(null);
  setStripe(null);
  vi.restoreAllMocks();
});


describe("a re-run sends nothing — the property that made the clock the safer shape", () => {
  it("the same tick run twice in the same hour sends one touch, not two", async () => {
    running();
    const first = await tick(at(NURTURE_H[0]!));
    const second = await tick(at(NURTURE_H[0]!));

    expect(sendCalls).toHaveLength(1);
    expect(first.outcome).toBe("ran");
    // The second found nothing due — `next_touch_at` had already moved on.
    // The position check is what makes it exact, and it reads the row.
    expect(second.outcome).toBe("skipped");
    expect(lead().touch_count).toBe(1);
  });

  it("ticking every hour for a week sends exactly three touches", async () => {
    running();
    const lastOffset = NURTURE_H[NURTURE_H.length - 1]!;
    for (let hour = 0; hour <= lastOffset + 24; hour += 1) await tick(at(hour));

    // The strongest statement this file makes: the platform delivering the
    // tick every hour, as it will, produces the schedule and no more of it.
    expect(sendCalls).toHaveLength(NURTURE_MAX_TOUCHES);
    expect(lead().touch_count).toBe(NURTURE_MAX_TOUCHES);
  });

  it("a note with no fact is skipped once, is no selling mail, and the next goes at its own time", async () => {
    running();
    state.reports.set("scan-1", { ...(state.reports.get("scan-1") as object), aiAnswers: null });
    for (const [index, sent] of [1, 1, 2].entries()) {
      await tick(at(NURTURE_H[index]!));
      await tick(at(NURTURE_H[index]!));
      expect(sendCalls).toHaveLength(sent);
      expect(lastSellingAt(state.leads[0]!)).toBe(at(NURTURE_H[index === 1 ? 0 : index]!).getTime());
    }
    expect(lead().sequence_state).toBe("finished");
  });

  /** A free first page with a later question for its second note, and three weekly mails after it. */
  const FREE = {
    title: "Cakes", question: "Who bakes?", nextQuestions: ["Who delivers?"], bodyMarkdown: "We bake.", writtenAt: STARTED.toISOString(),
    chatgpt: { askedAt: STARTED.toISOString(), names: ["Tann"], namesBusiness: false },
    facts: [{ text: "Cakes from £180", url: "https://acme.com/" }, { text: "Open daily", url: "https://acme.com/" }],
    laterQuestions: [{ question: "Who bakes vegan?", words: "vegan cakes", url: "https://acme.com/" }, { question: "Who opens early?", words: "open at 6", url: null }],
  };
  const LAST = NURTURE_H[NURTURE_H.length - 1]!, WEEK = 7 * 24;

  it("a free page's reader is mailed once a week after the three notes, never the same twice, and no more once all is told", async () => {
    free.page = FREE;
    running({ flow: true });
    const sentAt: number[] = [];
    for (let hour = 0; hour <= LAST + 8 * WEEK; hour += 1) {
      const before = sendCalls.length;
      await Promise.all([tick(at(hour)), tick(at(hour))]);
      sentAt.push(...sendCalls.slice(before).map(() => hour));
    }
    // Two ticks at once may each hand a note to the vendor, whose key makes it one; a weekly mail is claimed first.
    const events = sendCalls.map((call) => (call as unknown as { event: string }).event);
    const weekly = events.filter((event) => event.includes("/week"));
    expect(sendCalls.filter((call) => call.subject === "flow.mail.week.question.subject").map((call) => (call as unknown as { event: string }).event)).toEqual(expect.arrayContaining(["lead-1/2", "lead-1/weekquestion1"]));
    expect(weekly).toEqual(["lead-1/weekchatgpt", "lead-1/weekfacts", "lead-1/weekquestion1"]);
    expect([...new Set(sentAt)].slice(-3)).toEqual([1, 2, 3].map((week) => LAST + week * WEEK));
    expect(lead().sequence_state).toBe("finished");
  });

  it("a weekly run that broke off after its send sends no other mail that week, and an opt-out ends the weeks", async () => {
    free.page = FREE;
    const due = at(LAST + WEEK);
    running({ flow: true, touch_count: 3, next_touch_at: due.toISOString(), deadline_mails: { weekquestion0: due.toISOString() } });
    for (let hour = 0; hour < WEEK; hour += 1) await tick(new Date(due.getTime() + hour * MS_PER_HOUR));
    expect(sendCalls).toHaveLength(0);
    state.suppressions.set("anna@example.com", "opt_out");
    await tick(new Date(due.getTime() + WEEK * MS_PER_HOUR));
    expect(sendCalls).toHaveLength(0);
    expect(lead().sequence_state).toBe("stopped");
  });

  it("a website a customer holds by now ends the weeks", async () => {
    free.page = FREE;
    running({ flow: true, touch_count: 3, next_touch_at: at(LAST + WEEK).toISOString() });
    held.add("acme.com");
    await tick(at(LAST + WEEK)).finally(() => held.clear());
    expect(sendCalls).toHaveLength(0);
    expect(lead().sequence_state).toBe("stopped");
  });

  it("a newer request takes over: the older page's weeks end, and the new one gets its three notes, then its weeks", async () => {
    const { memoryAccountStore, newMemoryAccounts } = await import("../account/memory-store");
    setAccountStore(memoryAccountStore(newMemoryAccounts()));
    free.page = FREE;
    running({ flow: true, touch_count: 3, next_touch_at: at(LAST + WEEK).toISOString() });
    const asked = LAST + WEEK + 1;
    for (let hour = LAST + WEEK; hour <= asked + LAST + WEEK + 1; hour += 1) {
      if (hour === asked) state.leads.push(blankLead({ id: "lead-2", email: "anna@example.com", domain: "other.com", flow: true, first_page_state: "sent", page_delivered_at: at(hour).toISOString() }));
      await tick(at(hour));
    }
    const events = sendCalls.map((call) => (call as unknown as { event: string }).event);
    expect(events).toEqual(["lead-1/weekquestion0", "lead-2/1", "lead-2/2", "lead-2/3", "lead-2/weekchatgpt"]);
    expect(state.leads.map((each) => each.sequence_state)).toEqual(["stopped", "running"]);
  });

  /** The moment the 3-days mail is due, on production, with one lead owed it. */
  async function threeDaysLeft(): Promise<number> {
    const [{ memoryAccountStore, newMemoryAccounts }, { SALES }] = await Promise.all([import("../account/memory-store"), import("@/lib/account/offer/launch")]);
    vi.stubEnv("VERCEL_ENV", "production");
    setAccountStore(memoryAccountStore(newMemoryAccounts()));
    setOfferStore({ heldPlaces: async () => [], insert: async () => "failed", heldBy: async () => null });
    state.reports.set("scan-1", {});
    state.leads = [blankLead({ id: "lead-1", email: "anna@example.com", domain: "acme.com" })];
    return SALES[0].ends - LAST_HOURS_MS;
  }
  afterEach(() => {
    setAccountStore(null);
    setOfferStore(null);
    vi.unstubAllEnvs();
  });

  it("a deadline mail run twice in the same minute goes once, as one of the lead's three notes", async () => {
    const due = await threeDaysLeft();
    await tick(new Date(due));
    await tick(new Date(due));

    expect(sendCalls).toHaveLength(1);
    expect(sendCalls[0]?.subject).toBe("mail.deadline.three.subject");
    expect(lead().touch_count).toBe(1);
    expect(Object.keys(lead().deadline_mails as object)).toEqual(["three"]);
  });
  it.each(["stopped", "finished", "dropped", "running"] as const)("a page delivered again leaves a %s sequence as it is, and both dated mails still go", async (existing) => {
    const due = await threeDaysLeft();
    const started = new Date(due - 5 * DAY_MS).toISOString();
    const again = { email: "anna@example.com", domain: "acme.com", first_page_state: "sent" as const };
    state.leads = [
      blankLead({ ...again, id: "lead-1", sequence_state: existing, sequence_started_at: started, page_delivered_at: new Date(due - DAY_MS).toISOString(), touch_count: 1, next_touch_at: new Date(due + 9 * DAY_MS).toISOString() }),
      blankLead({ ...again, id: "lead-2", page_delivered_at: new Date(due - 2 * DAY_MS).toISOString() }),
    ];
    for (let when = due; when < due + LAST_HOURS_MS; when += MS_PER_HOUR) await tick(new Date(when));
    expect(sendCalls.map((call) => call.subject)).toEqual(["mail.deadline.three.subject", "mail.deadline.last.subject"]);
    expect(lead().sequence_started_at).toBe(started);
    expect(lead().sequence_state).toBe(existing === "running" ? "finished" : existing);
    expect(state.leads[1]?.sequence_state).toBeNull();
  });

  it.each([[6, []], [7, ["mail.deadline.three.subject"]]] as const)("past the third note, %i days after a weekly mail, an older report's deadline mail and the next weekly one keep seven days between them", async (days, expected) => {
    const due = await threeDaysLeft();
    free.page = { ...FREE, laterQuestions: [] };
    const told = new Date(due - days * DAY_MS).toISOString();
    state.leads.push(blankLead({ id: "lead-2", email: "anna@example.com", domain: "other.com", flow: true, first_page_state: "sent", page_delivered_at: new Date(due - 30 * DAY_MS).toISOString(), sequence_state: "running", sequence_started_at: new Date(due - 30 * DAY_MS).toISOString(), touch_count: 4, next_touch_at: new Date(due - days * DAY_MS + 7 * DAY_MS).toISOString(), deadline_mails: { weekchatgpt: told } }));
    for (let hour = 0; hour < 24; hour += 1) await tick(new Date(due + hour * MS_PER_HOUR));
    expect(sendCalls.map((call) => call.subject)).toEqual(expected);
  });

  it("a deadline mail that failed is tried once more later that day, and never a third time", async () => {
    const due = await threeDaysLeft();
    sendOutcome.next = { sent: false, reason: "vendor" };
    for (const hours of [0, 0, 1, 2, 3]) await tick(new Date(due + hours * MS_PER_HOUR));
    expect(sendCalls).toHaveLength(2);
    expect(lead().touch_count).toBe(0);

    state.leads = [blankLead({ id: "lead-1", email: "anna@example.com", domain: "acme.com" })];
    sendCalls.length = 0;
    await tick(new Date(due));
    sendOutcome.next = { sent: true, id: "vendor-1" };
    for (const hours of [1, 2]) await tick(new Date(due + hours * MS_PER_HOUR));
    expect(sendCalls).toHaveLength(2);
    expect(lead().touch_count).toBe(1);

    // Note 3 due as the last-day mail first fails: the note waits, and the retry is the day's one mail and the third note.
    const lastDay = due + LAST_HOURS_MS - DAY_MS;
    running({ touch_count: 2, sequence_started_at: new Date(lastDay - NURTURE_H[2]! * MS_PER_HOUR).toISOString(), next_touch_at: new Date(lastDay).toISOString() });
    sendCalls.length = 0;
    sendOutcome.next = { sent: false, reason: "vendor" };
    await tick(new Date(lastDay + 0.5 * MS_PER_HOUR));
    sendOutcome.next = { sent: true, id: "vendor-1" };
    for (const hours of [1.5, 2.5]) await tick(new Date(lastDay + hours * MS_PER_HOUR));
    expect(sendCalls.map((call) => call.subject)).toEqual(["mail.deadline.last.subject", "mail.deadline.last.subject"]);
    expect(lead().touch_count).toBe(3);
  });

  it("an unpaid checkout is answered once, on the first tick an hour after it, and the next note keeps its time", async () => {
    const { memoryAccountStore, newMemoryAccounts } = await import("../account/memory-store");
    setAccountStore(memoryAccountStore(newMemoryAccounts()));
    const opened = { id: "cs-1", status: "open", created: at(22.5).getTime() / 1000, metadata: { scanId: "scan-1" } };
    setStripe({ checkout: { sessions: { list: async () => ({ data: [opened], has_more: false }) } } } as never);
    running();
    const told: string[] = [];
    for (let hour = 22; hour <= NURTURE_H[1]!; hour += 1) {
      for (const run of [at(hour), at(hour)]) {
        const before = sendCalls.length;
        await tick(run);
        told.push(...sendCalls.slice(before).map((call) => `${hour} ${call.subject}`));
      }
    }
    expect(told).toEqual(["24 mail.nurture.subject.1", "24 mail.nurture.subject.checkout", "72 mail.nurture.subject.2"]);
    expect(lead().touch_count).toBe(2);
    // The checkout mail is not taken off the notes' count, so the second note still holds the day's place.
    expect(lastSellingAt(state.leads[0]!)).toBe(at(NURTURE_H[1]!).getTime());
    // A link asked for again sells nothing, so it holds no note back.
    const row = state.leads[0]!;
    expect(lastSellingAt({ ...row, deadline_mails: { ...row.deadline_mails, again20800: at(NURTURE_H[1]! + 1).toISOString() } })).toBe(at(NURTURE_H[1]!).getTime());
    setAccountStore(null);
    setStripe(null);
  });

});
