// This Week's window over every site-local day of two weeks in three zones: the site's own week from setup, today in
// it, no past pane promising its day, one count on This Week and Overview. And the shell's line: the week of service, or the first due date.
import { describe, expect, it } from "vitest";
import { FIXTURE_CALENDAR_FACTS, FIXTURE_PLAN_HEAD } from "./facts";
import { assembleMonth, pagesThisWeek, weekOf, type CalendarFacts } from "@/app/(account)/app/calendar/month";
import { addDays, commitEnd, dayKeyOf, monthOf } from "@/app/(account)/app/calendar/dates";
import { weekScreen } from "@/app/(account)/app/calendar/week-screen";
import { weekListOf } from "@/app/(account)/app/_overview/this-week";
import { weekStartFor } from "@/lib/scan/weekly/week";
import { weeksMeasured } from "@/app/(account)/app/_shell/weeks";
import { ALL_ARMS } from "./arms";

function screenOf(facts: CalendarFacts, setupDay: string | null) {
  const today = dayKeyOf(facts.now, facts.timeZone);
  const weekStart = weekStartFor({ at: facts.now, zone: facts.timeZone });
  // The commit re-dated to today, as a late-week re-plan leaves it: the window must not follow it.
  const head = { ...FIXTURE_PLAN_HEAD, weekStart, setupDay, commitStart: today };
  const months = [...new Set([weekStart, addDays(weekStart, 6)].map(monthOf))].map((month) => assembleMonth(facts, month, commitEnd(today, today)));
  const week = weekOf(months, { today, weekStart, setupDay });
  return { today, weekStart, week, screen: weekScreen({ week, head, published: null }) };
}

const NOWS = Array.from({ length: 14 }, (_, at) => new Date(Date.UTC(2026, 8, 14 + at, 12)));

describe.each(["Pacific/Kiritimati", "America/Los_Angeles", "UTC"])("This Week in %s", (zone) => {
  describe.each([["fixture", FIXTURE_CALENDAR_FACTS], ["every arm", ALL_ARMS]] as const)("over the %s week", (_, base) => {
    it.each(NOWS)("on %s draws the site's week through today, and no past day promises anything", (now) => {
      for (const setupDay of [null, dayKeyOf(now, zone)]) {
        const { today, weekStart, week, screen } = screenOf({ ...base, timeZone: zone, now }, setupDay);
        const days = screen.cards.map((card) => card.day);
        expect([days[0], days.includes(today)]).toEqual([setupDay ?? weekStart, true]);
        expect(days.at(-1)! <= addDays(weekStart, 6)).toBe(true);
        const list = weekListOf(week)!;
        expect([screen.head.pages, list.pages]).toEqual([pagesThisWeek(week), pagesThisWeek(week)]);
        expect(list.coming <= list.pages).toBe(true);
        for (const card of screen.cards.filter((each) => each.day < today)) {
          if (card.pane.kind !== "lines") expect(card.pane.next, card.day).toBeNull();
        }
        for (const entry of list.days.filter((each) => each.cell.day < today)) expect(entry.time, entry.cell.day).toBeNull();
      }
    });
  });
});

it("a week with only today dated, on its first day, draws one card", () => {
  const now = new Date("2026-09-14T15:00:00Z");
  const facts = { ...FIXTURE_CALENDAR_FACTS, now, drafts: FIXTURE_CALENDAR_FACTS.drafts.filter((draft) => draft.scheduledFor === "2026-09-14") };
  expect(screenOf(facts, null).screen.cards.map((card) => card.day)).toEqual(["2026-09-14"]);
});

const FREE_DAYS = { "after-first": "No page this day, as planned. That leaves you time to edit or stop the next one.", "setup-day": "Your setup day. Your first page comes next." } as const;
it.each(["2026-09-14", "2026-09-15", "2026-09-16", "2026-09-17"].flatMap((day) => [[day, "after-first"], [day, "setup-day"]] as const))("on %s an empty %s day says why with no badge, and a missed one keeps its words", (day, ending) => {
  const FREE = FREE_DAYS[ending];
  const facts = { ...FIXTURE_CALENDAR_FACTS, timeZone: "UTC", now: new Date(`${day}T15:00:00Z`), heldDays: [], drafts: [], endings: new Map([["2026-09-15", ending]] as const) };
  const { screen, week } = screenOf(facts, "2026-09-14");
  const said = (on: string) => screen.cards.filter((card) => card.day === on).map((card) => [card.state, card.emptyLine, card.stateLine, card.pane.kind === "lines" ? card.pane.lines : null]);
  expect(said("2026-09-15")).toEqual([[null, null, FREE, [FREE]]]);
  expect(weekListOf(week)!.days.some((each) => each.cell.day === "2026-09-15")).toBe(true);
  if (day > "2026-09-16") expect(said("2026-09-16")[0]!.slice(0, 1)).toEqual(["skipped"]);
});

it("the shell counts the week of service from the last measured Monday, dates a first check, and says nothing of weeks it could not read", () => {
  const firstDueOn = new Date("2026-09-07T06:00:00Z");
  const count = (lastWeek: string | null | undefined) => weeksMeasured({ lastWeek, week: 4, firstDueOn });
  expect(count("2026-09-14")).toEqual({ kind: "counted", week: 4, lastMeasuredOn: new Date("2026-09-14T00:00:00Z") });
  expect(count(null)).toEqual({ kind: "none", firstDueOn });
  expect(count(undefined)).toEqual({ kind: "unread" });
});
