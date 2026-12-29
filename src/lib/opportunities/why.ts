// SPEC §7 — why the week chose a page, as Plan, the stop page and the Monday mail say it.
import { TOPIC_FIT } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import type { PlanReason, PointPart } from "./types";

type Part = PlanReason["parts"][number];

/** Whether a `demand` part is a measured volume, not only a question seen asked. An older week stored 2 points for one. */
export const isSearched = (part: Part): boolean => part.volume !== undefined || part.n >= 2;

/** Whether a `fit` part is the top fit. An older week stored its 3 as 3 points. */
export const isTopFit = (part: Part): boolean => (part.fit ?? part.n) >= TOPIC_FIT.top;

/** The parts a page's why can state, most specific first: the short label
 *  and the sentence Plan's day rows carry. */
export const WHY_LINE: readonly { part: PointPart; when?: (part: Part) => boolean; key: CopyKey; sentence: CopyKey }[] = [
  { part: "ai_gap", key: "calendar.week.why.ai-gap", sentence: "calendar.reason.ai-gap" },
  { part: "linked_by_ai", key: "calendar.week.why.linked-by-ai", sentence: "calendar.reason.linked-by-ai" },
  { part: "works_here", key: "calendar.week.why.works-here", sentence: "calendar.reason.works-here" },
  { part: "demand", when: isSearched, key: "calendar.week.why.searched", sentence: "calendar.reason.searched" },
  { part: "demand", key: "calendar.week.why.asked", sentence: "calendar.reason.asked" },
  { part: "fit", when: isTopFit, key: "calendar.week.why.fit", sentence: "calendar.reason.fit" },
];

// Counts read as the app's own figures do (`formatCount`), in the app and the mail alike.
const COUNT = new Intl.NumberFormat("en-US");

/** A stored `YYYY-MM-DD` as the reason lines write it: "19 Nov", or with its year "19 Nov 2026". */
export function writtenDay(iso: string, year = false): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).format(new Date(`${iso}T00:00:00Z`));
}

/** The counts a `works_here` part states: the pages of its kind judged working, of those judged at all. */
export function judgedOf({ working, notMoving }: Part): { working: string; judged: string } {
  return { working: COUNT.format(working ?? 0), judged: COUNT.format((working ?? 0) + (notMoving ?? 0)) };
}

/** The stored reason's one why and its slot values, or `undefined` where none is stored. A dated event comes first and
 *  is stated only with every slot it stored. */
export function whyOf(reason: PlanReason | null | undefined): { key: CopyKey; sentence: CopyKey; values?: Record<string, string> } | undefined {
  const hot = reason?.hot;
  if (hot?.signal === "news" && [hot.event, hot.date, hot.a, hot.b].every((slot) => typeof slot === "string" && slot !== "")) {
    return { key: "calendar.week.why.news", sentence: "calendar.reason.news", values: { event: hot.event, day: writtenDay(hot.date), date: writtenDay(hot.date, true), a: hot.a, b: hot.b } };
  }
  const parts = reason?.parts ?? [];
  for (const line of WHY_LINE) {
    const part = parts.find((each) => each.part === line.part && (line.when?.(each) ?? true));
    if (part !== undefined) return { key: line.key, sentence: line.sentence, values: { n: COUNT.format(part.n), ...judgedOf(part) } };
  }
  return undefined;
}
