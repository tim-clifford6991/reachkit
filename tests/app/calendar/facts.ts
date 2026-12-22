// One site's September as the calendar's store reads it: every stage, both weekend days, and an instruction's empty date.
import { measured } from "@/lib/measure/measured";
import type { CalendarFacts, DraftOnDay } from "@/app/(account)/app/calendar/month";
import type { PlanHeadFacts } from "@/app/(account)/app/calendar/provider";

export const FIXTURE_MONTH = "2026-09";
const AT = new Date("2026-09-14T06:00:00Z");

const live = Object.fromEntries(["01", "02", "03", "04", "05", "06", "07", "09", "11", "14"].map((d) => [`2026-09-${d}`, "published" as const]));
const SCHEDULE: Readonly<Record<string, DraftOnDay["state"]>> = {
  ...live,
  "2026-09-08": "unpublished",
  "2026-09-10": "needs_attention",
  "2026-09-12": "skipped",
  "2026-09-15": "in_review",
  "2026-09-16": "generating",
  "2026-09-17": "approved",
  "2026-09-18": "planned",
  "2026-09-20": "planned",
  "2026-09-21": "planned",
};

const DRAFTS = Object.entries(SCHEDULE).map(([day, state]): DraftOnDay => ({
  draftId: `draft-${day}`,
  title: `Page for ${day}`,
  state,
  scheduledFor: day,
  why: { search: "crm pricing", askedAs: "What does a CRM cost?", bestRival: { domain: "capterra.com", position: measured(2, AT) }, youStand: measured(14, AT), doneWhen: "In the top 20", winnability: "winnable", volume: measured(90, AT), difficulty: measured(12, AT), ceiling: 36, engines: [] },
  measuredAt: AT,
  liveUrl: state === "published" ? `https://content.example.com/${day}` : null,
  vetoDeadline: state === "in_review" ? new Date("2026-09-16T14:00:00Z") : null,
  publishAt: state === "approved" ? new Date(`${day}T13:00:00Z`) : null,
  enteredReview: ["published", "unpublished", "in_review", "approved"].includes(state),
  verification: { kind: "never", because: state === "unpublished" ? "taken_down_first" : "no_live_address" },
  unpublishOutcome: state === "unpublished" ? "removed" : null,
  ...(state === "unpublished" || state === "skipped" ? { ended: { kind: "stopped", on: day } } : {}),
  needsYou: state === "needs_attention" ? { kind: "live_edit" } : null,
  standing: null,
  update: false,
  whyLine: "Buyers search for this.",
  ...(state === "generating" ? { startedAt: new Date("2026-09-15T11:00:00Z") } : {}),
}));

export const FIXTURE_CALENDAR_FACTS: CalendarFacts = Object.freeze({
  timeZone: "America/New_York",
  now: new Date("2026-09-15T14:00:00Z"),
  stop: null,
  drafts: DRAFTS,
  spares: ["crm onboarding checklist", "crm for freelancers"],
  instructions: { "2026-09-19": "noindex_pages" as const },
  stoppedDays: ["2026-09-13"],
  heldDays: [],
  destination: { kind: "hosted" as const, healthy: true },
  customerChangeHoldsPages: null,
  changeHoldsGeneration: null,
  unusedSupply: 2,
  supplyMeasured: true,
});

export const FIXTURE_PLAN_HEAD: PlanHeadFacts = Object.freeze({
  week: 3,
  publishTime: "09:00",
  weekStart: "2026-09-14",
  lastCheck: "2026-09-14",
  setupDay: "2026-09-01",
  commitStart: "2026-09-15",
});
