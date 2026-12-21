// BUILD §4.5 — Overview's facts, as a fixture.
//
// **This is the reserved fixture account's Overview, and nobody else's.**
// `provider.ts` answers `isReservedFixtureAccount` from here and reads every
// other account's facts live. It is one exported constant, not a generator,
// so the layout and visual sweeps stay deterministic.
import { SITE_CHECK_FIX } from "@/lib/presentation/site-issues";
import type { OverviewFacts } from "./model";
import type { WaitingPageFacts } from "./waiting";
import type { WaitingPage as ShellWaitingPage } from "../_shell/model";
import { FIXTURE_PUBLISHED } from "./content-fixture";

/** A fixed instant, so the fixture's dates do not move with the clock. */
const MONDAY = (dayOfAugust: number): Date => new Date(Date.UTC(2026, 7, dayOfAugust, 6, 0, 0));

/** The day the fixture is "opened" on: Friday 4 September 2026. */
const FIXTURE_TODAY = new Date(Date.UTC(2026, 8, 4, 14, 30, 0));

/** What the card shows of the shell fixture's page in review beyond the shell's own three facts. */
const FIXTURE_WAITING_PAGE: Omit<WaitingPageFacts, "draftId" | "title" | "goesLiveAt"> = Object.freeze({
  update: true,
  lead: "Most teams compare onboarding tools on price first and switch within a year. The three questions below sort the shortlist faster, and none of them is about the monthly fee.",
  readerHost: "content.example.com",
});

export const FIXTURE_OVERVIEW_FACTS: OverviewFacts = Object.freeze({
  today: FIXTURE_TODAY,

  supply: Object.freeze({ exhausted: false, unmeasured: false, measuring: false, short: true, firstArrivalShortfall: false }),

  // Two pages in review, and three checks on the customer's own site, so
  // the site-fix line is drawn and nothing needs the customer (board Main).
  waiting: Object.freeze([
    {
      kind: "pending_veto" as const,
      title: "How teams pick an onboarding tool",
      since: new Date(Date.UTC(2026, 8, 4, 6, 0, 0)),
      vetoDeadline: new Date(Date.UTC(2026, 8, 5, 6, 0, 0)),
      href: "/app/draft/fixture-veto",
    },
    ...(["sitemap", "broken_links", "slow_pages"] as const).map((check) => ({
      kind: "site_issue" as const,
      check,
      count: check === "sitemap" ? 1 : 3,
      over: check === "sitemap" ? 1 : 40,
      severity: "worth_fixing" as const,
      since: MONDAY(31),
      fix: SITE_CHECK_FIX[check]!,
      pages: check === "sitemap" ? [] : ["https://example.com/a", "https://example.com/b", "https://example.com/c"],
      ...(check === "slow_pages" ? { ms: [4100, 3900, 3800] } : {}),
      href: `/app/issues?fix=${check}`,
    })),
    {
      kind: "pending_veto" as const,
      title: "Onboarding checklists that actually get used",
      // The oldest veto item, so this is the one the cap shows — and its
      // window is still open: its stored deadline closes at 20:42 on the
      // 4th, which is 6 h 12 m after `FIXTURE_TODAY`, the very duration
      // UI-SPEC S12 prints. It used to start a full day earlier, so the
      // panel stated `0 h 0 m` — true, but a picture of an expired window
      // rather than of the screen the set draws.
      since: new Date(Date.UTC(2026, 8, 3, 20, 42, 0)),
      vetoDeadline: new Date(Date.UTC(2026, 8, 4, 20, 42, 0)),
      href: "/app/draft/fixture-veto-2",
    },
  ]),

  // What went live last, the newest of `content-fixture.ts`'s pages.
  lastLive: Object.freeze({ title: FIXTURE_PUBLISHED[0]!.title, at: FIXTURE_PUBLISHED[0]!.publishedAt }),
});

/** The reserved account's facts around the shell fixture's page in review. */
export function fixtureOverviewFacts(review: ShellWaitingPage | null): OverviewFacts {
  return { ...FIXTURE_OVERVIEW_FACTS, waitingPage: review === null ? null : { ...review, ...FIXTURE_WAITING_PAGE } };
}
