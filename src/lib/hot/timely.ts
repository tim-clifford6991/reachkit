// SPEC §7 *A page for what is new in the market*: a page on a stored event takes the week's earliest open dates while the
// event is new. Pure.
import { TIMELY_DAYS } from "@/lib/config/constants";
import { TEMPLATES } from "@/lib/generate/templates";
import { hotFacts } from "./facts";
import type { Opportunity, PlanReason } from "@/lib/opportunities/types";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** The event a page states as its reason at `at`: one still new that changes what a buyer does. Stored jsonb. */
export function timelyReason(o: Pick<Opportunity, "evidence">, at: Date): Pick<PlanReason, "hot"> {
  const hot = o.evidence?.family === "write" ? o.evidence.hot : undefined;
  if (typeof hot?.reason?.date !== "string" || hot.changes === false) return {};
  return (at.getTime() - Date.parse(`${hot.reason.date}T00:00:00Z`)) / DAY_MS <= TIMELY_DAYS ? { hot: hot.reason } : {};
}

/** A timely page's research at the commit: its event's reports, which the weekly pass read at 0¢ and its page is written
 *  from, against the sources the page cites; `null` on any other page. What it did not measure is null, never 0. */
export function hotResearch(o: Pick<Opportunity, "evidence">) {
  const urls = [...new Set(hotFacts(o).map((fact) => fact.url))], need = TEMPLATES.insights.sources;
  if (urls.length === 0) return null;
  return { standard: { parts: [{ part: "sources" as const, have: urls.length, need, state: urls.length >= need ? "met" : "short" }], met: urls.length >= need, pending: false }, read: { R: urls.length, Q: null, F: null, urls } };
}

/** The week's dated rows with the timely ones first, freshest event first, in the judgement's order otherwise. */
export function timelyFirst<T extends { reason: Pick<PlanReason, "hot"> }>(entries: readonly T[]): T[] {
  const on = (entry: T): string => entry.reason.hot?.date ?? "";
  return [...entries].sort((a, b) => (on(a) < on(b) ? 1 : on(a) > on(b) ? -1 : 0));
}
