// BUILD §4.6 — the calendar's facts, as a fixture.
//
// **This is the reserved fixture account's calendar, and nobody else's.**
// `provider.ts` answers `isReservedFixtureAccount` from here and every other
// account from the live reads below, so what this file holds is one
// account's data rather than a placeholder for a missing one. It is what
// keeps the layout and visual sweeps deterministic: the real screens are the
// same components, drawn from a database.
//
// Where each field comes from for a live account:
//
//   drafts / state / veto deadline  → `drafts-read.ts`, over §9's rows
//   why / doneWhen / winnability    → §7 `src/lib/opportunities/`
//   youStand / measuredAt           → §11 `src/lib/scan/weekly/`
//   instructions                    → REQ-047's outstanding instruction
//   stoppedDays                     → §11's stopped-work record
//   heldDays                        → §9 `src/lib/publish/switch`'s held set
//   unusedSupply                    → §7 `supplyDepth()`
//
// It is one exported constant with a **fixed** `now`, not a generator: a
// fixture that moved with the clock would make the layout conformance sweep
// non-deterministic, and "today" is the thing this screen is most opinionated
// about. 2026-09-15 is a Tuesday in the site's zone; the month it sits in
// carries every state the grid can draw, including both weekend columns, so
// one screenshot exercises the whole of §4.6.
import type { PlanHeadFacts } from "./provider";
import { measured, measuredZero, unmeasured } from "@/lib/measure/measured";
import { whyLineOf, whySentenceOf } from "./card-lines";
import type { CalendarFacts, DraftOnDay, WhyThisPage } from "./month";
import type { DayKey } from "./dates";
import type { ContentType } from "@/lib/opportunities/content-type";
import type { Evidence, PlanReason } from "@/lib/opportunities/types";
import { generatedLabel } from "@/lib/presentation/generated";
import type { State } from "./stages";
import { CONTENT_FIXTURE_NOW, FIXTURE_PUBLISHED } from "../_overview/content-fixture";

export const FIXTURE_TIME_ZONE = "America/New_York";
/** 10:00 in the site's zone on 2026-09-15. */
export const FIXTURE_NOW = CONTENT_FIXTURE_NOW;
export const FIXTURE_MONTH = "2026-09";

/** The date the fixture's one measurement was taken — REQ-043 c10's single
 *  provenance line states this and nothing beside each value. */
const MEASURED_AT = new Date(Date.UTC(2026, 8, 14, 6, 0, 0));

/** Specimen opportunity evidence. Customer data, not product voice: a
 *  search query and a page title are values the engine will read from
 *  `opportunities.evidence` (#40), and the copy registry does not speak
 *  them. */
interface Specimen {
  title: string;
  search: string;
  askedAs: string;
  bestRival: WhyThisPage["bestRival"];
  youStand: WhyThisPage["youStand"];
  doneWhen: string;
  winnability: WhyThisPage["winnability"];
  /** What the page is optimising for (issue 867): the demand, the search's
   *  difficulty and where the AI engines stood. The third specimen carries
   *  an unmeasured difficulty, so the reserved account draws that arm too. */
  volume: WhyThisPage["volume"];
  difficulty: WhyThisPage["difficulty"];
  engines: WhyThisPage["engines"];
}

const SPECIMENS: readonly Specimen[] = [
  {
    title: "How to choose a CRM for a small team",
    search: "best crm for small teams",
    askedAs: "What CRM should a small team use?",
    bestRival: { domain: "hubspot.com", position: measured(4, MEASURED_AT) },
    youStand: measured(14, MEASURED_AT),
    doneWhen: "Ranked in the top 20 for the target search within 3 weeks",
    winnability: "winnable",
    volume: measured(210, MEASURED_AT),
    difficulty: measured(12, MEASURED_AT),
    engines: [
      { engine: "ai_overview", standing: "names_others" },
      { engine: "ai_mode", standing: "no_answer" },
      { engine: "chatgpt", standing: "names_you" },
    ],
  },
  {
    title: "CRM pricing, compared",
    search: "crm pricing comparison",
    askedAs: "How much does a CRM cost?",
    bestRival: { domain: "capterra.com", position: measured(2, MEASURED_AT) },
    youStand: measuredZero(0, MEASURED_AT),
    doneWhen: "Cited in an AI answer for the target question within 6 weeks",
    winnability: "reach",
    volume: measured(90, MEASURED_AT),
    difficulty: measured(28, MEASURED_AT),
    engines: [
      { engine: "ai_overview", standing: "names_others" },
      { engine: "ai_mode", standing: "names_others" },
      { engine: "chatgpt", standing: "unmeasured" },
    ],
  },
  {
    title: "Moving from spreadsheets to a CRM",
    search: "spreadsheet to crm migration",
    askedAs: "How do I move my spreadsheet into a CRM?",
    // The vendor placed no rival for this search: the dash beside the
    // domain, never a `#0`.
    bestRival: { domain: "reddit.com", position: unmeasured("undeterminable", MEASURED_AT) },
    youStand: unmeasured("undeterminable", MEASURED_AT),
    doneWhen: "Ranked in the top 20 for the target search within 3 weeks",
    winnability: "not-yet",
    volume: measured(40, MEASURED_AT),
    // The vendor gave this search no difficulty: the dash and its line.
    difficulty: unmeasured("undeterminable", MEASURED_AT),
    engines: [{ engine: "ai_overview", standing: "no_answer" }],
  },
];

function whyOf(index: number): WhyThisPage {
  const s = SPECIMENS[index % SPECIMENS.length] as Specimen;
  return {
    search: s.search,
    askedAs: s.askedAs,
    bestRival: s.bestRival,
    youStand: s.youStand,
    doneWhen: s.doneWhen,
    winnability: s.winnability,
    volume: s.volume,
    difficulty: s.difficulty,
    // The ceiling a cold-start site is judged against (§6, issue 858).
    ceiling: 36,
    engines: s.engines,
  };
}

/** date → state. Every stage appears, and both weekend columns carry a page
 *  (§4.6: "weekends included"). This week is full, as board Plan draws it; the
 *  dates with no row here are emptied by an arm of `EMPTY_PRECEDENCE`. */
const SCHEDULE: Readonly<Record<DayKey, State>> = {
  "2026-09-01": "published",
  "2026-09-02": "published",
  "2026-09-03": "published",
  "2026-09-04": "published",
  "2026-09-05": "published", // Saturday
  "2026-09-06": "published", // Sunday
  "2026-09-07": "published",
  "2026-09-08": "unpublished", // → empties its date (page_cannot_go_live)
  "2026-09-09": "published",
  "2026-09-10": "needs_attention",
  "2026-09-11": "published",
  "2026-09-12": "skipped", // → empties its date (page_cannot_go_live)
  "2026-09-14": "published",
  "2026-09-15": "in_review", // today
  "2026-09-16": "generating", // being written, a day ahead
  "2026-09-17": "approved",
  "2026-09-18": "planned",
  // 2026-09-19 holds an instruction.
  "2026-09-20": "planned", // Sunday
  // The commit's last date, the next Monday, when the weekly check runs: drawn under Next Week.
  "2026-09-21": "planned",
};

/**
 * This week's place for the fixture's live pages, by date (issue 930).
 *
 * Three of the four arms a live card can draw, so one screenshot exercises
 * the number rule: a place that rose, a place that fell, and a place
 * measured for the first time. Every other live date carries no standing at
 * all, which is the fourth — the card names the day its place is first
 * measured ("Mon"), exactly as a page published since the last pass does.
 */
const STANDINGS: Readonly<Record<DayKey, { position: number; previous: number | null }>> = {
  "2026-09-01": { position: 11, previous: 17 },
  "2026-09-05": { position: 23, previous: 15 },
  "2026-09-07": { position: 31, previous: null },
};

/** The states a page can only be in by having passed through review. */
const REVIEWED: readonly State[] = Object.freeze([
  "in_review",
  "approved",
  "publishing",
  "published",
  "unpublished",
] as const);

/** The moment the one check ran on the fixture's published page — a fixed
 *  instant, because a fixture that drifted with the clock would make the
 *  layout sweep non-deterministic. */
const CHECKED_AT = new Date(Date.UTC(2026, 8, 15, 9, 0, 0));

/** A live day's title is the page Overview's fixture published that day,
 *  so both screens name one page alike; every other day has its own. */
const LIVE_TITLES: ReadonlyMap<string, string> = new Map(FIXTURE_PUBLISHED.map((page) => [page.url ?? "", page.title]));
const TITLES: Readonly<Record<DayKey, string>> = {
  "2026-09-08": "Following up on a quote, step by step",
  "2026-09-10": "Sharing one inbox with a CRM",
  "2026-09-12": "Who on the team should own the CRM",
  "2026-09-15": "CRM pricing, compared",
  "2026-09-16": "Moving from spreadsheets to a CRM",
  "2026-09-17": "Free CRMs and what they leave out",
  "2026-09-18": "Getting the team to use the CRM",
  "2026-09-20": "Connecting your CRM to Gmail",
  "2026-09-21": "Choosing a CRM your sales team will use",
};

/** The type each new page is written as, in turn, so the chip says each. */
const TYPES: readonly ContentType[] = ["listicle", "how_to", "qa", "documentation", "research", "offering", "insights"];

// A timely page, written and planned; a page an earlier daily placement moved, and one it moved out of the week.
const NEWS = { points: 7, parts: [{ part: "fit" as const, n: 3 }, { part: "timely" as const, n: 4 }], rule: null, hot: { signal: "news" as const, event: "Acme CRM 5.2 adds shared inbox rules and team routing to CRM", date: "2026-09-11", a: "TechCrunch", b: "The Verge", key: "news:fixture", detectedOn: "2026-09-15" } };
// A planned page's stored reason with every part a new page can carry and its research read; one still queued; none.
const EVIDENCE: Evidence = {
  family: "write",
  query: "getting a team to use a crm",
  volume: measured(90, MEASURED_AT),
  rival: null,
  askedBeside: { term: "crm adoption", serpAt: MEASURED_AT, newSince: new Date(Date.UTC(2026, 8, 7)) },
  trend: { quarterly: 42, at: MEASURED_AT },
  prompt: { id: "prompt-fixture", text: "Which CRM do small sales teams keep using?" },
  win: { signal: "prompt", competitor: "pipedrive.com", absent: "answer-fixture" },
  fitFact: { text: "Most teams are set up in an afternoon, with a guided import from their spreadsheet.", source: { kind: "page", url: "https://content.example.com/onboarding" } },
  angle: { pattern: "P2", promise: "what keeps a team using it after the first week", gap: 1 },
};
const PARTS: PlanReason["parts"] = (["fit", "demand", "ai_gap", "rising", "new_site", "works_here", "outsized", "no_footprint", "not_working_here"] as const).map((part) => ({ part, n: part === "fit" ? 3 : 1, ...(part === "works_here" ? { working: 3, notMoving: 1 } : part === "not_working_here" ? { working: 0, notMoving: 2 } : {}) }));
const URLS = ["https://www.pipedrive.com/en/blog/crm-adoption", "https://blog.hubspot.com/sales/crm-adoption", "https://www.reddit.com/r/sales/comments/crm_adoption"];
const PLANS: Readonly<Record<DayKey, DraftOnDay["plan"]>> = {
  "2026-09-18": { evidence: EVIDENCE, reason: { points: 6, parts: PARTS, rule: "best", research: { state: "met", R: 6, Q: 4, F: 2, estWords: 1400, urls: URLS } } },
  "2026-09-16": { evidence: { family: "write", query: "moving from spreadsheets to a crm", volume: measured(140, MEASURED_AT), rival: null, trend: { quarterly: 18, at: MEASURED_AT } }, reason: { points: 4, parts: PARTS.slice(0, 2), rule: "best", research: { state: "short", R: 2, Q: 0, F: 0, estWords: 900, urls: URLS.slice(0, 2) } } },
  "2026-09-20": { evidence: { ...EVIDENCE, fitFact: null, angle: { ...EVIDENCE.angle!, gap: 0 } }, reason: { ...NEWS, research: { state: "queued", R: null, Q: null, F: null, estWords: null, urls: [] } } },
};
const HOT: Readonly<Record<DayKey, Partial<DraftOnDay>>> = {
  "2026-09-15": { hotLine: whyLineOf(NEWS), whyLine: whySentenceOf(NEWS), movedOut: [{ search: "crm migration checklist", day: "2026-09-17" }] },
  "2026-09-18": { moved: { from: "2026-09-15", search: "acme crm 5.2 shared inbox rules" } },
  "2026-09-20": { hotLine: whyLineOf(NEWS), whyLine: whySentenceOf(NEWS), update: false, type: "insights", proposed: { title: "Acme CRM 5.2 Shared Inbox Rules: What Changes for a Small Sales Team", label: generatedLabel({ pageTitle: "acme crm 5.2 shared inbox rules", written: false }).label } },
};

const DRAFTS: readonly DraftOnDay[] = Object.entries(SCHEDULE).map(([day, state], index) => {
  const specimen = SPECIMENS[index % SPECIMENS.length] as Specimen;
  const [y, m, d] = day.split("-").map(Number);
  const liveUrl = `https://content.example.com/${day}`;
  return {
    draftId: `draft-${day}`,
    title: (state === "published" ? LIVE_TITLES.get(liveUrl) : TITLES[day]) ?? specimen.title,
    state,
    scheduledFor: day,
    why: whyOf(index),
    measuredAt: MEASURED_AT,
    liveUrl: state === "published" ? liveUrl : null,
    vetoDeadline: state === "in_review" ? new Date(Date.UTC(2026, 8, 16, 14, 0, 0)) : null,
    publishAt:
      state === "approved" || state === "publishing"
        ? new Date(Date.UTC(y ?? 2026, (m ?? 9) - 1, d ?? 1, 13, 0, 0))
        : null,
    // Whether the draft ever reached review. A page that is in review, or
    // past it, has by definition; one still on its way there has not. The
    // fixture's `needs_attention` page is §8 rule 4's — generation failed
    // twice and no one ever read it — which is the state the restart
    // control is open on (#143).
    enteredReview: REVIEWED.includes(state),
    // What became of the page (#217). Only a delivered page has a check to
    // report, and only an unpublished one has a finding: every other state
    // carries the `never` disposition, which is true of it.
    verification:
      state === "published"
        ? {
            kind: "done",
            result: {
              outcome: "found",
              checks: {
                reachable: { kind: "measured", value: true, at: CHECKED_AT },
                indexable: { kind: "measured", value: true, at: CHECKED_AT },
                sitemap: { kind: "measured", value: true, at: CHECKED_AT },
                aiReadable: { kind: "measured", value: true, at: CHECKED_AT },
              },
              checkedAt: CHECKED_AT,
            },
          }
        : state === "unpublished"
          ? { kind: "never", because: "taken_down_first" }
          : { kind: "never", because: "no_live_address" },
    unpublishOutcome: state === "unpublished" ? "removed" : null,
    ...(state === "unpublished" || state === "skipped" ? { ended: { kind: "stopped" as const, on: day } } : {}),
    // Issue 880: the fixture's one page that needs the founder is the
    // `needs_attention` one, held on the founder's own edit: a cause critical
    // for them (owner O7), so it still says Needs you.
    needsYou: state === "needs_attention" ? { kind: "live_edit" as const } : null,
    // Issue 930: where the site stands for this page's search this week.
    // Only a live page has one, and only where the week measured it.
    standing: state === "published" ? (STANDINGS[day] ?? null) : null,
    // Every third specimen is an update of a page the site already has, so
    // the mark and its absence are both on the owner's own preview.
    update: index % 3 === 2,
    type: index % 3 === 2 ? "update" : (TYPES[index % TYPES.length] ?? null),
    // A new page still planned carries its proposed title; an update has none, so it keeps its search.
    ...(state === "planned" && index % 3 !== 2 ? { proposed: { title: TITLES[day] ?? specimen.title, label: generatedLabel({ pageTitle: whyOf(index).search, written: false }).label } } : {}),
    // Every page states why the week holds it, as the store does for every chosen draft.
    whyLine: whySentenceOf({ points: 5, parts: [{ part: "fit", n: 3 }, { part: index % 2 === 0 ? "demand" : "ai_gap", n: 2 }], rule: "best" }),
    ...HOT[day],
    ...(PLANS[day] === undefined ? {} : { plan: PLANS[day] }),
    // A planned page is stopped by the Monday mail's signed link, which the store signs on the server.
    ...(state === "planned" ? { stopHref: `/veto/fixture-${day}` } : {}),
    ...(state === "generating" ? { startedAt: new Date(Date.UTC(2026, 8, 15, 11, 0, 0)) } : {}),
  };
});

export const FIXTURE_CALENDAR_FACTS: CalendarFacts = Object.freeze({
  timeZone: FIXTURE_TIME_ZONE,
  now: FIXTURE_NOW,
  // ReachKit is running, as board Plan draws the week.
  stop: null,
  drafts: Object.freeze(DRAFTS),
  // The committed week's spares, by the search each targets.
  spares: Object.freeze(["crm onboarding checklist", "crm for freelancers"]),
  // REQ-047 c5: while an instruction stands against a date, it is that
  // date's one account — outranking even ReachKit's own stop (ADR-061 point 3).
  instructions: Object.freeze({ "2026-09-19": "noindex_pages" as const }),
  // REQ-092 c1: a day ReachKit did not do the work. It carries the
  // stopped-work line, never the exhausted-supply one.
  stoppedDays: Object.freeze(["2026-09-13"] as const),
  // REQ-092 c5 (#116): a date whose planned page was held and went out
  // later. Empty, and honestly so — the held set is
  // `src/lib/publish/switch`'s and no reader of it exists yet (#45's
  // provider). A fixture date here would put an owner-owed line on the
  // owner's own preview of the month, which renders as nothing.
  heldDays: Object.freeze([] as readonly string[]),
  // Issue 880: the reserved fixture account publishes to a hosted host
  // that works — so no page of it is ever offered a reconnect.
  destination: Object.freeze({ kind: "hosted" as const, healthy: true }),
  customerChangeHoldsPages: null,
  // REQ-071 c11: the fixture account is replacing nothing.
  changeHoldsGeneration: null,
  // Supply left for the two spares, so the week draws no supply notice.
  unusedSupply: 2,
  // #765: the fixture account's market was measured.
  supplyMeasured: true,
});

/** The fixture account's week: its third, checked on its Monday, committed from the Tuesday as a real pass commits
 *  (the first date with no page), going live at the hour its scheduled pages carry (13:00 UTC is 09:00 in New York). */
export const FIXTURE_PLAN_HEAD: PlanHeadFacts = Object.freeze({
  week: 3,
  publishTime: "09:00",
  weekStart: "2026-09-14",
  lastCheck: "2026-09-14",
  setupDay: "2026-09-01",
  commitStart: "2026-09-15",
});
