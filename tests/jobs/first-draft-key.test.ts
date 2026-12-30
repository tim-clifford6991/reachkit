// A repeated first-draft send and the draft tick's own send for that day share one event id, so the platform runs one draft;
// and a site's run asks the week's titles while the day's own row is still open, before the write's first step.
import { expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { __setVendorTransportForTesting } from "../mail/resend-stub";
import { fakeDb } from "../publish/harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

applyEnvFixture();
const { client, sendSubjectEvents, subjectEvents } = await import("../../src/jobs/client");
const { dayEvent, draftGenerate } = await import("../../src/jobs/draft-generate");
const { alertFirstPages, missedDays, recordDraftDay, reopenDraftDay, startDay } = await import("../../src/lib/publish/daily");
const { dayEndingsBetween } = await import("../../src/lib/publish/daily/day-reason");
const { weekEvent } = await import("../../src/jobs/weekly-refresh");

it("a repeated first-draft delivery is one event, the tick's own", async () => {
  const site = { siteId: "site-1", timeZone: "America/New_York", publishTime: "09:00", vetoHours: 24 };
  const first = dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-06T12:00:00Z") });
  const sent: { id: string; name: string }[] = [];
  vi.spyOn(client, "send").mockImplementation((async (events: typeof sent) => {
    sent.push(...events);
    return { ids: [] };
  }) as never);

  await sendSubjectEvents("draft/generate", [first]);
  await sendSubjectEvents("draft/generate", [first]);
  const tick = subjectEvents("draft/generate", [dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-07T12:00:00Z") })]);

  expect(sent).toHaveLength(2);
  expect(new Set([...sent, ...tick].map((event) => `${event.name} ${event.id}`)).size).toBe(1);
  const pending = ["13", "14"].map((h) => dayEvent(site, { publishDate: "2026-09-07", hour: new Date("2026-09-06T12:00:00Z"), pending: true }, new Date(`2026-09-06T${h}:00:00Z`)).key);
  expect(new Set([tick[0]!.id, ...pending]).size).toBe(3);
});

it("asks the week's titles before the day's page is written", async () => {
  const steps: string[] = [];
  const step = (async (name: string) => { steps.push(name); if (name === "hold") throw new Error("stop"); return null; }) as never;
  await expect(draftGenerate.perSubject!({ data: { siteId: "site-1", publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z" }, now: new Date("2026-11-28T08:03:00Z"), step })).rejects.toThrow("stop");
  expect(steps).toEqual(["notice", "titles", "hold", "day-failed"]);
});

it("the run that writes a first page still waited for finishes its steps, and no other site's", async () => {
  db.seed("sites", [{ id: "site-w", setup_step: "first_page_waiting" }, { id: "site-c", setup_step: "first_page_closed" }]);
  const answers: Record<string, unknown> = { select: { ok: false, because: "already_drafted" } };
  const step = (async (name: string, body: () => Promise<unknown>) => (name === "day" || name === "first-page-steps" ? body() : (answers[name] ?? null))) as never;
  for (const siteId of ["site-w", "site-c"]) await draftGenerate.perSubject!({ data: { siteId, publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z" }, now: new Date("2026-11-28T08:03:00Z"), step });
  expect(db.rows("sites").map((row) => row.setup_step)).toEqual(["first_page_finished", "first_page_closed"]);
});

it("a day whose page is written stays drafted, linked and alerted when the steps cannot be marked", async () => {
  const steps: string[] = [], answers: Record<string, unknown> = { select: { ok: false, because: "already_drafted" } };
  const step = (async (name: string, body: () => Promise<unknown>) => { steps.push(name); return name === "day" || name === "first-page-steps" ? body() : (answers[name] ?? null); }) as never;
  const clock = { timeZone: "UTC", publishTime: "09:00", vetoHours: 24 };
  db.unwritable.add("sites");
  const outcome = await draftGenerate.perSubject!({ data: { siteId: "site-u", publishDate: "2026-11-29", hour: "2026-11-28T08:00:00Z", ...clock }, now: new Date("2026-11-28T08:03:00Z"), step }).finally(() => db.unwritable.delete("sites"));
  expect([outcome.outcome, steps.slice(-5), db.rows("draft_days").filter((row) => row.site_id === "site-u").map((row) => row.outcome)]).toEqual(["ran", ["day", "prices", "links", "alert", "first-page-steps"], ["drafted"]]);
});

it("a released week is sent again on the next hour's tick, and once within an hour", () => {
  const site = { siteId: "site-1", domain: "example.com", zone: "UTC", weekStart: "2026-12-14" };
  const ids = ["05:41", "05:58", "06:41"].map((at) => subjectEvents("weekly/refresh", [weekEvent(site, new Date(`2026-12-14T${at}:00Z`))])[0]!.id);
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

it("a day whose run failed, or whose write was cut off, is sent once more and never a third time", async () => {
  const hour = new Date("2026-12-14T08:00:00Z"), day = { siteId: "site-9", publishDate: "2026-12-15", hour };
  const ended = (at: Date) => recordDraftDay({ siteId: day.siteId, publishDate: day.publishDate, outcome: "failed", reason: "Error", at });
  const again = [{ ...day, again: true, rewrite: "retry" }];
  await ended(hour);
  expect(await missedDays([day])).toEqual(again);
  await reopenDraftDay(day.siteId, day.publishDate);
  expect(await missedDays([day])).toEqual(again);
  await ended(new Date("2026-12-14T09:07:31Z"));
  expect(await missedDays([day])).toEqual([]);
  await reopenDraftDay(day.siteId, day.publishDate);
  expect(await missedDays([day])).toEqual([]);
});

it("the day the free page leaves no whole window for is no missed day, and the next one is", async () => {
  db.seed("drafts", [{ id: "d1", site_id: "site-8", scheduled_for: "2026-12-14", state: "in_review", meta: { free_page: true, next_from: "2026-12-16" } }]);
  const day = (publishDate: string) => ({ siteId: "site-8", publishDate, hour: new Date("2026-12-14T08:00:00Z") });
  expect((await missedDays([day("2026-12-15"), day("2026-12-16")])).map((missed) => missed.publishDate)).toEqual(["2026-12-16"]);
  expect([await startDay("site-8", "2026-12-15"), await startDay("site-8", "2026-12-16")]).toEqual(["no_whole_window", null]);
  // The day it leaves free is told from that date alone; a day a due hour recorded keeps its own ending.
  await recordDraftDay({ siteId: "site-8", publishDate: "2026-12-17", outcome: "failed", reason: "Error", at: new Date("2026-12-16T08:00:00Z") });
  expect([...(await dayEndingsBetween("site-8", "2026-12-01", "2026-12-31"))]).toEqual([["2026-12-15", "after-first"], ["2026-12-17", "fault"]]);
});

it("a first draft's window opens when its review does, not when its job began, and a retried review keeps it", async () => {
  const opened: Date[] = [], done = new Map<string, unknown>();
  vi.doMock("@/lib/generate", () => ({ decideDayPage: async () => ({ ok: true, opportunityId: "o1", stored: true }), generateDayPage: async () => ({ ok: true, draftId: "d1" }), stopPage: async () => undefined }));
  vi.doMock("@/lib/publish/attempt/window", () => ({ enterReview: async (a: { at: Date }) => (opened.push(a.at), { kind: "entered", told: true }), publishDueAt: async () => null }));
  let read = new Date("2026-12-14T08:14:00Z"), cut = true;
  const step = (async (name: string, body: () => Promise<unknown>) => {
    if (name === "review" && cut) throw new Error((cut = false, read = new Date("2026-12-14T09:14:00Z"), "cut off"));
    if (!done.has(name)) done.set(name, await body());
    return done.get(name);
  }) as never;
  const { generateDraft } = await import("../../src/jobs/engine");
  const run = () => generateDraft({ siteId: "site-7", publishDate: "2026-12-15", now: new Date("2026-12-14T08:00:00Z"), clock: () => read, waits: false, step });
  await expect(run()).rejects.toThrow("cut off");
  expect(await run()).toEqual({ done: true });
  expect(opened).toEqual([new Date("2026-12-14T08:14:00Z")]);
  vi.doUnmock("@/lib/generate");
  vi.doUnmock("@/lib/publish/attempt/window");
});

it.each([
  ["joined the day before", "2026-12-13T10:00:00Z", "2026-12-13T10:20:00Z", "2026-12-14", ["2026-12-13"]],
  ["whose page was written across midnight", "2026-12-13T23:30:00Z", "2026-12-13T23:50:00Z", "2026-12-15", ["2026-12-13", "2026-12-14"]],
  ["finished setup days after joining", "2026-12-11T10:00:00Z", "2026-12-13T10:20:00Z", "2026-12-14", ["2026-12-11", "2026-12-12", "2026-12-13"]],
  ["connected days later", "2026-12-10T10:00:00Z", "2026-12-10T10:20:00Z", "2026-12-14", ["2026-12-10"]],
])("the setup days of a customer who %s", async (name, created_at, setup_completed_at, scheduled_for, days) => {
  const site_id = `site ${name}`, next_from = `2026-12-${Number(scheduled_for.slice(-2)) + 1}`;
  db.seed("sites", [{ id: site_id, created_at, setup_completed_at, timezone: "UTC" }]);
  db.seed("drafts", [{ id: `draft ${name}`, site_id, scheduled_for, state: "in_review", meta: { next_from } }]);
  // The joining day's own record of a website not connected is setup; a later day's record keeps its words.
  for (const publishDate of name === "connected days later" ? ["2026-12-10", "2026-12-11"] : []) await recordDraftDay({ siteId: site_id, publishDate, outcome: "no_page", reason: "waiting_for_address", at: new Date(created_at) });
  expect([...(await dayEndingsBetween(site_id, "2026-12-01", "2026-12-31"))]).toEqual([...days.map((day) => [day, "setup-day"]), ...(name === "connected days later" ? [["2026-12-11", "not-connected"]] : [])]);
});

it.each([
  ["whose page was written in time", { state: "in_review", day: "drafted", said: null }],
  ["whose pass failed", { status: "failed", said: "the first check failed" }],
  ["whose pass still runs", { status: "running", setup_stage: "scoring", said: "still running" }],
  ["whose day's cap was reached", { state: "skipped", day: "no_page", reason: "generate:no_room;ceiling:site", said: "a spending limit was reached" }],
  ["who waits for their own address", { day: "no_page", reason: "waiting_for_address", said: null }],
  ["who is the test customer", { status: "failed", domain: "rk-0123456789abcdef.test", said: null }],
  ["who set up an hour ago", { status: "running", setup: "2026-12-14T09:30:00Z", said: null }],
])("the owner hears once of a customer %s, or not at all", async (_name, a: { said: string | null; state?: string; day?: string; reason?: string; status?: string; setup_stage?: string; domain?: string; setup?: string }) => {
  const mails: string[] = [], site_id = "site-f";
  __setVendorTransportForTesting(async (payload) => (mails.push(payload), { status: 200, headers: {}, body: JSON.stringify({ id: "v" }) }));
  db.reset();
  db.seed("sites", [{ id: site_id, domain: a.domain ?? "bakery.example", is_test: false, setup_stage: a.setup_stage ?? null, setup_completed_at: a.setup ?? "2026-12-14T08:00:00Z" }]);
  db.seed("scans", [{ id: "p", site_id, tier: "deep", status: a.status ?? "done", stopped_reason: null }]);
  db.seed("drafts", a.state === undefined ? [] : [{ id: "d", site_id, state: a.state, transitions: [] }]);
  db.seed("draft_days", a.day === undefined ? [] : [{ site_id, outcome: a.day, reason: a.reason ?? null }]);
  for (const hour of ["10", "11"]) await alertFirstPages([site_id], new Date(`2026-12-14T${hour}:07:00Z`));
  __setVendorTransportForTesting(null);
  expect(mails.map((mail) => mail.includes(a.said!))).toEqual(a.said === null ? [] : [true]);
});
