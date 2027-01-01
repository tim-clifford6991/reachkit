// The fixture week with every arm the screen can draw: supply used up, and Sunday left empty by it.
import { FIXTURE_CALENDAR_FACTS } from "./facts";
import type { CalendarFacts } from "@/app/(account)/app/calendar/month";

export const ALL_ARMS: CalendarFacts = Object.freeze({
  ...FIXTURE_CALENDAR_FACTS,
  unusedSupply: 0,
  drafts: FIXTURE_CALENDAR_FACTS.drafts.filter((draft) => draft.scheduledFor !== "2026-09-20"),
});
