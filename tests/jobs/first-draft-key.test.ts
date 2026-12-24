// A repeated first-draft send and the draft tick's own send for that day share one event id, so the platform runs one draft;
// and a site's run asks the week's titles while the day's own row is still open, before the write's first step.
import { expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { fakeDb } from "../publish/harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

applyEnvFixture();
const { client, sendSubjectEvents, subjectEvents } = await import("../../src/jobs/client");
const { dayEvent, draftGenerate } = await import("../../src/jobs/draft-generate");
const { missedDays, recordDraftDay, reopenDraftDay } = await import("../../src/lib/publish/daily");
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
