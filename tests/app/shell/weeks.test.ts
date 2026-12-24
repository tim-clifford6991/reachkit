// The shell's week line: the caller's week of service once a weekly check measured the site, else the first due date.
import { expect, it } from "vitest";
import { weeksMeasured, type MeasuredWeek } from "@/app/(account)/app/_shell/weeks";

const MONDAY = (day: number): Date => new Date(Date.UTC(2026, 8, day, 6, 0, 0));
const FIRST_DUE = MONDAY(7);
const count = (domain: string, weeks: readonly MeasuredWeek[]) => weeksMeasured({ domain, weeks, week: 4, firstDueOn: FIRST_DUE });

it("a missed week leaves the week of service standing, and the last measured one dates the line", () => {
  const weeks = [
    { domain: "example.com", weekStart: MONDAY(7), measured: true },
    { domain: "example.com", weekStart: MONDAY(14), measured: true },
    { domain: "example.com", weekStart: MONDAY(21), measured: false },
  ];
  expect(count("example.com", weeks)).toEqual({ kind: "counted", week: 4, lastMeasuredOn: MONDAY(14) });
});

it("a domain no weekly check has measured states no week and names the date its first is due", () => {
  const none = { kind: "none", firstDueOn: FIRST_DUE };
  expect(count("example.com", [])).toEqual(none);
  expect(count("example.com", [{ domain: "example.com", weekStart: MONDAY(7), measured: false }])).toEqual(none);
  expect(count("new-domain.com", [{ domain: "old-domain.com", weekStart: MONDAY(7), measured: true }])).toEqual(none);
});
