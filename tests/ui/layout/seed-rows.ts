// tests/ui/layout/seed-rows.ts
//
// The rows the layout sweep's seed writes, as values rather than as SQL.
//
// Split out of `seed.ts` for one reason (issue #295): these are pure data
// and pure functions, and the assertion that they are shapes §7 could have
// produced belongs in the `node` project — which runs with no environment
// bindings at all, while `seed.ts` reaches `src/lib/scan/report` and so
// parses `src/lib/config/env.ts` the moment it is imported. `seed.ts`
// re-exports everything here, so no other file learns that this file exists.

import type { SiteIssuesSection } from "@/lib/site-issues/types";

/**
 * The live account's drafts, one per state the `/app` screens draw
 * differently (#206).
 *
 * Three states because that is what the shell, the overview and the
 * calendar each read for: a page in review is what the draft address
 * renders and what the veto window counts, a published one is what the
 * overview's "live" reads, and a planned one is what the calendar draws on
 * a future date. One state would leave two of the three live reads
 * rendering an empty arm, which is not the layout this sweep is here to
 * measure.
 */
export const LIVE_DRAFTS: readonly {
  id: string;
  state: string;
  title: string;
  /** Days from today, in the site's own zone, that this page sits on
   *  (issue #269).
   *
   *  **Without one the calendar has nothing to draw.** `scheduledPagesFor`
   *  selects `drafts` on `scheduled_for` between the month's ends, so a
   *  draft with a null date lands on no cell: every day was an empty-day
   *  account, every stage filter read `0` — correctly, since the counts are
   *  derived from the very cells the grid renders — and the calendar's
   *  *populated* arm had never been rendered by any sweep. Three dates in
   *  the current month, so the grid carries a page in three different
   *  stages and the filters have something to count. */
  scheduledIn: number;
}[] = Object.freeze([
  { id: "00000000-0000-0000-0000-0000000000e1", state: "in_review", title: "How teams pick an onboarding tool", scheduledIn: 1 },
  { id: "00000000-0000-0000-0000-0000000000e2", state: "published", title: "Onboarding checklists that survive week one", scheduledIn: -1 },
  { id: "00000000-0000-0000-0000-0000000000e3", state: "planned", title: "What to measure after a rollout", scheduledIn: 3 },
]);

/** The live account's page that waits for its customer's press. */
export const UNSEEN_DRAFT_ID = "00000000-0000-0000-0000-0000000000e4";

/** Where and when the live account's published page went live: the sweep's Monday, before its today. */
export const LIVE_PUBLISHED = Object.freeze({ slug: "onboarding-checklists", at: "2026-09-07T11:30:00.000Z" });

/** A page of the live account's own whose address is longer than a phone is wide, with nowhere to break. */
const LONG_PATH = "/journal/2026/10/0f8c2a7e5b9d4c1aa3e6f0b2d8c4e1a9b7f3d5c2e8a0b4f6d1c3e5a7b9d2f4e6";

/** Site Fixes with a fix per shape it draws: slow pages with times, broken links with their holders, a fault of the whole site. */
export function liveSiteIssues(domain: string): SiteIssuesSection {
  const page = (path: string) => `https://${domain}${path}`;
  const own = [page("/"), page(LONG_PATH), page("/pricing")];
  const fix = { ran: true, severity: "worth_fixing" } as const;
  return {
    pagesChecked: 40,
    checkedPages: own,
    stoppedBy: "complete",
    issues: [
      { ...fix, check: "slow_pages", count: 2, over: 38, unit: "pages", pages: own.slice(0, 2), ms: [4_210, 5_380] },
      { ...fix, check: "broken_links", count: 1, over: 61, unit: "links", pages: [page("/blog/old-post")], from: [page("/pricing")] },
      { ...fix, check: "phone_usability", count: 1, over: 40, unit: "pages", severity: "critical", pages: [page("/pricing")] },
      { ...fix, check: "ai_readers_blocked", count: 2, over: 6, unit: "ai_readers", pages: [] },
    ],
  };
}

/**
 * The instant the whole sweep calls now — the seed's rows and the app's own
 * render path both (issue #305).
 *
 * **Why the sweep needs one at all.** Two screens draw content that is a
 * function of the date rather than of a row: `/app`'s growth chart labels its
 * x-axis with the Mondays of a trailing window ending *this* week, and
 * `/app/calendar` draws the month today falls in and marks today's cell. A
 * baseline of either is a picture of the week it was taken in — the overview's
 * three week labels moved every Monday (#305), and the calendar was dropped
 * from the sweep altogether for it (#295, #299).
 *
 * **And why pinning the rows alone could not fix it.** `ACCESS_ENDS_ON` above
 * works because nothing asks that day to be *recent* — `hasActiveAccess()`
 * only asks that it is in the future. The measured weeks are the opposite:
 * the overview reads a rolling twelve-week window, so weeks pinned to fixed
 * Mondays fall out of it about twelve weeks later and the two measurement
 * tiles go unmeasured. Freezing the rows without freezing the window trades a
 * weekly wobble for a cliff.
 *
 * So this value is handed to the app as `RK_FIXED_NOW` (`browser.ts`) and read
 * back by `src/lib/config/now.ts`, which every surface's clock read goes
 * through. The seed and the screen then agree by construction.
 *
 * **Midday UTC**, for `ACCESS_ENDS_ON`'s reason: a day written in the site's
 * own zone renders as the day before in every zone west of midnight UTC.
 * A Tuesday, so the frozen week has a Monday behind it and the calendar's
 * marked cell is not on a grid edge.
 */
export const SWEEP_NOW = "2026-09-08T12:00:00.000Z";

/** `SWEEP_NOW` as a `Date`, for the arithmetic below. */
export function sweepNow(): Date {
  return new Date(SWEEP_NOW);
}

/** A `scheduled_for` date, `days` from the sweep's own today, as the column
 *  stores it. Computed at midday UTC so a zone either side of it cannot land
 *  the date on the day before or after.
 *
 *  **One clock read, not three** (issue #295). The year, month and day used
 *  to come from three separate `new Date()` calls, so a run that crossed
 *  UTC midnight between the first and the third composed a date out of two
 *  different days — the rarest possible flake, and one nothing would have
 *  explained afterwards. Since #305 there is no clock read at all: the day
 *  is `SWEEP_NOW`'s, which is the same day the app renders as today. */
export function scheduledFor(days: number): string {
  const now = sweepNow();
  const midday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12);
  return new Date(midday + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The day every seeded account's access ends — `users.paid_through`.
 *
 * **A fixed date, not `now() + interval '365 days'`** (issue #304). The
 * billing card states this day in words: "cancelling keeps everything
 * running until Sep 8, 2027" is a sentence on `/app/settings`, inside the
 * captured viewport, and a date computed from the clock at seed time made
 * that sentence a different one every day. Two visual baselines taken on
 * two days differed by 60-odd pixels in a 40x8 box — the day and the year
 * of this date, and the shift the narrower glyph put on everything after
 * it. Under `MAX_DIFFERING_RATIO`, so the check passed while the
 * regeneration rewrote the file: a picture that changes on its own, hidden
 * by the tolerance meant for rendering noise.
 *
 * `hasActiveAccess()` is `paid_through > now()` and nothing else (ADR-050),
 * so the only thing this value has to be is in the future — and being a
 * *fixed* future day is what makes the sentence the same on every run.
 * `tests/build/layout-seed-shapes.test.ts` fails while there is still a
 * year of headroom left, so it is moved deliberately rather than found
 * expired by a red sweep.
 *
 * Midday UTC, the same reason `scheduledFor` uses it: the day is written in
 * the site's own zone, and midnight UTC renders as the day before in every
 * zone west of it — the first capture of this pin said "Dec 31, 2029" for a
 * date named 2030-01-01.
 */
export const ACCESS_ENDS_ON = "2030-01-01T12:00:00.000Z";

/** The day every seeded site finished setup — `sites.setup_completed_at`.
 *  Fixed for the same reason, though no screen states it: the gate reads
 *  only whether it is null, and a seed with one clock read left in it is a
 *  seed somebody has to re-check the next time a column becomes a
 *  sentence. */
export const SETUP_COMPLETED_ON = "2026-08-17T09:00:00.000Z";

/** The instant every seeded opportunity's evidence was measured at.
 *
 *  Fixed, and deliberately not read off the clock: the calendar's store
 *  puts this date straight onto the day panel's provenance line
 *  (`measuredAtOf`), so a date derived from today would move a rendered
 *  sentence — and the committed baseline under it — on every run. */
export const EVIDENCE_MEASURED_AT = "2026-08-24T09:00:00.000Z";

/** The demand the `index`-th seeded opportunity was chosen on. Distinct per
 *  index so `rankOpen` has a strict order to return rather than a
 *  three-way tie broken by whichever `created_at` the inserts happened to
 *  land on — the order the month's days are filled in is then the same on
 *  every run. */
export function seededVolume(index: number): number {
  return 1900 - index * 500;
}

/**
 * §7's Write evidence, whole, for the `index`-th seeded opportunity.
 *
 * **Whole is the point** (issue #295). This used to be `{"family":"write"}`
 * and nothing else, which is not an `Evidence` any part of §7 could have
 * written: the type's Write arm carries `query`, `volume` and `rival`, and
 * `readOpportunity` hands the object it read back as one without checking.
 * The calendar's `measuredAtOf` then read `.at` off an absent `volume` and
 * the whole route threw — so `/app/calendar` on the live sweep was Next's
 * own error page, with none of the app's stylesheet on it, from the first
 * baseline that was ever taken of it.
 */
export function writeEvidence(index: number): string {
  const at = EVIDENCE_MEASURED_AT;
  return JSON.stringify({
    family: "write",
    query: `onboarding tools ${index}`,
    volume: { kind: "measured", value: seededVolume(index), at },
    rival: {
      domain: "appcues.com",
      url: { kind: "measured", value: `https://appcues.com/onboarding-tools-${index}`, at },
      position: { kind: "measured", value: index + 2, at },
    },
  }).replaceAll("'", "''");
}

/** §7's acceptance test for the same row. `{"check": "..."}` was not one of
 *  the three forms either: `doneWhen` fell through both named arms to
 *  `gate_cleared`, which is the one form a Write row can never carry. */
export function acceptanceFor(index: number): string {
  return JSON.stringify({ form: "top20", query: `onboarding tools ${index}` }).replaceAll("'", "''");
}

/**
 * The customer's published page the sweep photographs S19 against
 * (issue #418).
 *
 * **Why there is a page here at all.** The hosted route resolves its
 * customer from the `Host` header and then looks that host's site up for a
 * page at the address in the URL. The sweep sent a host whose site had
 * published nothing, so every capture of `/hosted-page/{slug}` was the 404
 * — the one approved screen the CI render path (#404) could not review,
 * because the picture it composed against S19 was an empty frame. These
 * rows are the page that host now serves.
 *
 * **Every value is fixed, and the date is the set's own.** S19 draws
 * "published 4 Sep 2026" and the byline is `publishedAt` written in the
 * site's zone, so the instant is that day rather than `now()` — a baseline
 * whose byline moved every midnight is a baseline that goes red for
 * nobody's change.
 *
 * **The body is the shape the set draws**: an opening paragraph, a section
 * heading, the paragraph §8's recorded passage sits inside, a second
 * heading and a closing paragraph. The passage occurs verbatim in the body
 * because `markPassage` marks what it finds and marks nothing otherwise —
 * a fixture whose passage had drifted from its body would photograph the
 * unmarked arm while claiming to photograph the marked one.
 *
 * The FAQ draws no pixel: `FAQPage` is emitted into the head from
 * `meta.faq`. It is here so the arm the sweep renders is the whole page a
 * customer gets, schema included, rather than the half of it that shows.
 */
export const PUBLISHER_PAGE = Object.freeze({
  draftId: "00000000-0000-0000-0000-0000000000f1",
  /** The address the page went live at — the last segment of `live_url`,
   *  and the `[[...slug]]` fixture `routes.ts` already enumerates this route
   *  with, so the sweep's URL and the published row name one page. */
  slug: "best-onboarding-tools",
  title: "Best Onboarding Tools",
  /** The eyebrow, off `sites.category`. */
  category: "employee onboarding software",
  publishedAt: "2026-09-04T09:00:00.000Z",
  bodyMd: [
    // The two boxes generation opens every page with (SPEC §7, 2026-10-03).
    ":::answer",
    "Pick the tool your team can still run after the first week: one owner per step, a checklist " +
      "the new hire can see, and an export of everything you wrote.",
    ":::",
    "",
    ":::takeaways",
    "- A named owner on every step keeps a stalled account moving.",
    "- Ask for the export before you buy.",
    ":::",
    "",
    "Picking an onboarding tool is mostly a question of who has to run it after the first week.",
    "",
    "## What the shortlist has in common",
    "",
    "Every tool here puts a name against each step, so a stalled account has an owner rather " +
      "than a queue. Two thirds of new hires say a checklist they can see is what got them to " +
      "their first real task. That is most of the difference between a tool and a folder of " +
      "documents.",
    "",
    "## What to check before you buy",
    "",
    "Ask for the export. A tool that cannot hand back the checklists you wrote is a tool you " +
      "cannot leave, and the leaving is the part nobody budgets for.",
    "",
    // SPEC §7 (2026-09-20, issue 929) — a table, because until this body
    // had one **no swept route carried a table at all**, and a table is
    // the one block on a published page that scrolls sideways inside its
    // own box. That box has to be reachable from a keyboard (axe's
    // `scrollable-region-focusable`), and this is the page the sweep
    // renders to hold it. Four columns and long cells, because a table
    // that fits its column proves nothing about one that does not.
    "## What each plan includes",
    "",
    "| Plan | Seats | What's included | Right for |",
    "| --- | ---: | --- | --- |",
    "| Starter | 10 | Checklists, one owner per step, email reminders | A first hire every month or two |",
    "| Team | 50 | A starter, plus templates per role and a shared calendar | A team hiring in batches |",
    "| Company | 250 | A team, plus reporting, SSO and an export that actually works | A company with a people team |",
  ].join("\n"),
  grounded: Object.freeze({
    passage:
      "Two thirds of new hires say a checklist they can see is what got them to their first real task.",
    url: "https://research.example.org/onboarding-2026",
    readAt: "2026-09-01T09:00:00.000Z",
  }),
  /** What the made line counts (SPEC §7, 2026-10-11): a fact read from the
   *  site's own pages. */
  made: Object.freeze({
    factsUsed: Object.freeze([
      Object.freeze({
        passage: "Every checklist has one owner for each step.",
        url: "https://publisher.test/features",
      }),
    ]),
  }),
  faq: Object.freeze([
    Object.freeze({
      question: "How long should onboarding take?",
      answer:
        "Long enough for a new hire to finish one real task on their own, which is usually the first week.",
    }),
    Object.freeze({
      question: "Can we move our checklists to another tool later?",
      answer: "Only where the tool exports them. Ask for the export before you buy, not after.",
    }),
  ]),
});

/** A local trade whose category and 60-character town are long enough to wrap their read-as chips on a phone. */
export const LONG_READ_AS = Object.freeze({
  domain: "eastriding-heating.example.org",
  category: "emergency plumbing, boiler servicing and central heating repair",
  town: "Kingston upon Hull and the villages of the East Riding coast",
});

/**
 * Three of the live site's own pages as the scan read them, so the facts card on a live page's detail
 * draws passages from the database, as a customer's does. Paths only: the seed puts the domain in front.
 */
export const LIVE_OWN_PAGES: readonly { path: string; html: string }[] = Object.freeze([
  {
    path: "/about",
    html:
      "<html><head><title>About Acme</title></head><body><main><h1>About Acme</h1>" +
      "<p>Acme has helped more than 120 small teams move their onboarding out of spreadsheets since 2019.</p>" +
      "<p>Every new account gets a named person who answers questions within one working day.</p>" +
      "</main></body></html>",
  },
  {
    path: "/pricing",
    html:
      "<html><head><title>Acme pricing</title></head><body><main><h1>Pricing</h1>" +
      "<p>Plans start at 29 euros a month and you can cancel from your account page at any time.</p>" +
      "<p>We set up your first checklist with you on a call before you pay anything.</p>" +
      "</main></body></html>",
  },
  {
    path: LONG_PATH,
    html: "<html><head><title>Journal</title></head><body><main><h1>Journal</h1><p>Teams that name one owner per step finish setup in under 10 days.</p></main></body></html>",
  },
]);

/** The insert that puts `LIVE_OWN_PAGES` on a scan as the site's own reads, at the evidence's measured time. */
export function ownPagesInsert(scanId: string, domain: string): string {
  const reads = LIVE_OWN_PAGES.map(({ path, html }, i) => {
    const payload = { url: `https://${domain}${path}`, status: 200, html, bytes: html.length, readAt: EVIDENCE_MEASURED_AT };
    return `('${scanId}', 'egress.safeFetch', 'sweep-own-${i}', 1, 0, 0, null, '${JSON.stringify(payload).replaceAll("'", "''")}'::jsonb, timestamptz '${EVIDENCE_MEASURED_AT}')`;
  });
  return `insert into fetches (scan_id, source, cache_key, policy_version, reserved_cents, cost_cents, billed_cents, payload, created_at) values ${reads.join(", ")};`;
}
