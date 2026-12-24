// SPEC §4 — Plan, while its read is in flight: the screen's own head, then the week's seven rows.
//
// The head is `PlanHead`'s own waiting shape: its three lines are read from the week, so they
// arrive with it. Nothing stands in for the statement of supply: most accounts have none, and a box
// for a line that does not arrive is a screen that jumps. Every region is `frame.ts`'s.
import type React from "react";
import { PLAN } from "./frame";
import { PlanHead } from "./PlanHead";
import { PlanSkeleton } from "./PlanSkeleton";

export default function CalendarLoading(): React.JSX.Element {
  return (
    <div className={PLAN} data-testid="calendar-waiting">
      <PlanHead words={null} />
      <PlanSkeleton />
    </div>
  );
}
