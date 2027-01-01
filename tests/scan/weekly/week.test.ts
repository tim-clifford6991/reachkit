// The week in the site's own zone, and which stories are one story.
import { describe, expect, it } from "vitest";
// The module's public entry reaches `@/lib/db`, which reads `env` at import.
import "../run/harness";
import { weekStartFor } from "@/lib/scan/weekly";
import { isWeeklyDue, localClock } from "@/lib/scan/weekly/week";

// 2026-09-07 is a Monday.
const MONDAY_0600_UTC = new Date("2026-09-07T06:00:00Z");
const LA = "America/Los_Angeles"; // UTC−7 on this date
const BERLIN = "Europe/Berlin"; // UTC−6 on this date

describe("the gate is the site's own local Monday, never Mon 06:00 UTC", () => {
  it("a site at UTC−7 is NOT due at 06:00 UTC — its own clock still says Sunday", () => {
    expect(localClock(MONDAY_0600_UTC, LA)).toMatchObject({ weekday: 7, hour: 23 });
    expect(isWeeklyDue({ at: MONDAY_0600_UTC, zone: LA })).toBe(false);
  });
});

describe("weekStartFor returns the site-local Monday, for every offset", () => {
  it("crosses a spring-forward transition without skipping a Monday", () => {
    // Europe/Berlin springs forward on 2026-03-29 (a Sunday).
    for (let hour = 0; hour < 24 * 9; hour++) {
      const at = new Date(Date.UTC(2026, 2, 23, 0, 0, 0) + hour * 3_600_000);
      const start = weekStartFor({ at, zone: BERLIN });
      expect(["2026-03-23", "2026-03-30"]).toContain(start);
      expect(localClock(new Date(`${start}T12:00:00Z`), "UTC").weekday).toBe(1);
    }
  });
});

it("two results of one watch search are one story only where their titles share words beyond the search's own", async () => {
  const { storiesOf } = await import("@/lib/scan/weekly/market-changes");
  const row = (url: string, title: string) => ({ url, domain: new URL(url).hostname, title, source: "", publishedAt: "2026-11-20", query: "Google AI Overviews" });
  const stories = storiesOf([
    row("https://nbclosangeles.com/a", "LAUSD disables Google AI Overviews, reviews Google search"),
    row("https://seroundtable.com/b", "Google AI Overviews with unfaded citations"),
    row("https://techpolicy.press/c", "AI Overviews cut clicks 40% in randomized study"),
    row("https://superpowerdaily.com/d", "Study: Google AI Overviews cut outbound clicks 40%"),
  ]);
  expect(stories.map((story) => story.map((r) => new URL(r.url).hostname))).toEqual([["techpolicy.press", "superpowerdaily.com"]]);
});
