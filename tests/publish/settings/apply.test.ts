// What a saved publishing setting does to each page not yet published. Pure: no clock, no database.
import { describe, expect, it } from "vitest";
import { NOT_YET_PUBLISHED, newVetoDeadline } from "@/lib/publish/settings/apply";
import type { PublishingSettings } from "@/lib/publish/settings/settings";
import { publishMoment } from "@/lib/publish/publishable/predicate";
import { STATES } from "@/lib/publish/machine/table";
import type { State } from "@/lib/publish/types";

const HOUR = 3_600_000;
const BERLIN = { vetoHours: 24, publishTime: "09:00", timezone: "Europe/Berlin" };
const DATE = "2027-01-12";
const ENTERED = new Date("2027-01-12T02:00:00Z");
const OWN = new Date("2027-01-12T08:00:00Z");

function deadline(next: Partial<PublishingSettings>, over: Partial<Parameters<typeof newVetoDeadline>[0]> = {}): Date {
  return newVetoDeadline({ state: "in_review", enteredReviewAt: ENTERED, currentDeadline: OWN, date: DATE, correction: false, next: { ...BERLIN, ...next }, changedAt: new Date("2027-01-12T03:00:00Z"), ...over });
}

describe("a dated page keeps its own day whatever is saved", () => {
  it.each<[string, Partial<PublishingSettings>, string, { currentDeadline?: Date }?]>([
    ["a longer window", { vetoHours: 168 }, "2027-01-12T08:00:00.000Z"],
    ["a later publish time", { publishTime: "10:00" }, "2027-01-12T09:00:00.000Z"],
    ["an earlier publish time never shortens the window", { publishTime: "06:00" }, "2027-01-12T08:00:00.000Z"],
    ["a zone to the west", { timezone: "America/New_York" }, "2027-01-12T14:00:00.000Z"],
    ["a zone whose day ends first", { timezone: "Pacific/Auckland", publishTime: "17:00" }, "2027-01-12T10:59:00.000Z", { currentDeadline: new Date("2027-01-12T16:00:00Z") }],
  ])("%s", (_name, change, goesLive, over = {}) => {
    const next = { ...BERLIN, ...change };
    expect(publishMoment(deadline(change, over), DATE, next).toISOString()).toBe(goesLive);
  });

  it("a window with room before the day still lengthens, and never shortens", () => {
    const entered = new Date("2027-01-08T08:00:00Z"), currentDeadline = new Date("2027-01-09T08:00:00Z");
    expect(deadline({ vetoHours: 72 }, { enteredReviewAt: entered, currentDeadline })).toEqual(new Date(entered.getTime() + 72 * HOUR));
    expect(deadline({ vetoHours: 24 }, { enteredReviewAt: entered, currentDeadline: OWN })).toEqual(OWN);
  });

  it("a fact's correction keeps the one window its set was told", () => {
    expect(deadline({ vetoHours: 168 }, { date: null, correction: true })).toEqual(OWN);
  });
});

describe("every page not yet published is in scope, and no other", () => {
  it("the set is the states minus the three a page rests in, which keep their deadline", () => {
    const resting: State[] = ["published", "skipped", "unpublished"];
    expect([...NOT_YET_PUBLISHED].sort()).toEqual(STATES.filter((s) => !resting.includes(s)).slice().sort());
    for (const state of resting) expect(deadline({ vetoHours: 168 }, { state, date: null })).toEqual(OWN);
  });
});
