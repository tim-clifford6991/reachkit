// SPEC §7 — why the week chose a page, as This Week, the stop page and the Monday mail say it: the event it is on, then the
// one judgement's two sentences, then that Google already shows the website for it.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { PlanReason } from "./types";

type Part = NonNullable<PlanReason["parts"]>[number];

/** What a week committed before the one judgement says, by the part it stored, most specific first. A `demand` with no
 *  volume and 1 point was only seen asked, and a `fit` is close at 3 alone. */
const EARLIER: readonly [part: string, sentence: CopyKey, when?: (part: Part) => boolean][] = [
  ["ai_gap", "calendar.reason.ai-gap"],
  ["linked_by_ai", "calendar.reason.linked-by-ai"],
  ["demand", "calendar.reason.searched", (part) => part.volume !== undefined || (part.n ?? 0) >= 2],
  ["demand", "calendar.reason.asked"],
  ["fit", "calendar.reason.fit", (part) => (part.fit ?? part.n ?? 0) >= 3],
];

/** A stored `YYYY-MM-DD` as the reason lines write it: "19 Nov", or with its year "19 Nov 2026". */
export function writtenDay(iso: string, year = false): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).format(new Date(`${iso}T00:00:00Z`));
}

/** The event a page is on, as a card's short label and as a sentence; `null` unless every slot is stored. */
export function newsOf(reason: PlanReason | null | undefined): { label: string; sentence: string } | null {
  const hot = reason?.hot;
  if (hot?.signal !== "news" || ![hot.event, hot.date, hot.a, hot.b].every((slot) => typeof slot === "string" && slot !== "")) return null;
  return {
    label: copy("calendar.week.why.news", { day: writtenDay(hot.date), event: hot.event }),
    sentence: copy("calendar.reason.news", { event: hot.event, date: writtenDay(hot.date, true), a: hot.a, b: hot.b }),
  };
}

/** The stored reason, a sentence each: what it helps with where it holds no other, and none where no reason is stored. */
export function whyOf(reason: PlanReason | null | undefined): string[] {
  const said = [newsOf(reason)?.sentence, reason?.reader, reason?.adds, reason?.shown === true ? copy("calendar.reason.shown") : null].flatMap((text) => (text == null || text.trim() === "" ? [] : [text]));
  if (reason == null || said.length > 0) return said;
  const earlier = EARLIER.find(([name, , when]) => reason.parts?.some((part) => part.part === name && (when?.(part) ?? true)));
  return [copy(earlier?.[1] ?? "calendar.reason.fit.helps")];
}

/** The same as one line; `null` where none is stored. */
export const whyLineOf = (reason: PlanReason | null | undefined): string | null => whyOf(reason).join(" ") || null;
