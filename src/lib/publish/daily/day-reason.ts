// SPEC §7 *No day is silent*: a day a due hour left with no page states its stored reason in one fixed sentence.
import type { HardRule } from "@/lib/generate/rules/types";
import { publishDb } from "../db";

/** What a day with no page can have ended on; each is the key `calendar.day.reason.<ending>`. */
export type DayEnding = "unsupported" | "harm" | "cap" | "not-connected" | "none-left" | "fault" | "stopped";

/** A stored reason's first segment, to its first two `:` parts, as the day's writer composes it. */
const BY_SEGMENT: Readonly<Record<string, DayEnding>> = { waiting_for_address: "not-connected", "review:no_destination": "not-connected", "generate:no_opportunity": "none-left", "generate:no_room": "cap" };

/** The stopping rules that are harm (SPEC §0); every other one is a claim no source supports. */
const HARM: ReadonlySet<string> = new Set<HardRule>(["unsafe_markup", "do_not_claim"]);

/** What ended one topic of the `tried:` trail, `<topic>=<why>`, its rules joined by `+`; what is not named is a fault. */
function endingOfTry(why: string): DayEnding {
  if (why === "customer_stop") return "stopped";
  if (why.startsWith("rules:")) return HARM.has(why.slice("rules:".length).split(/[+,]/)[0]!) ? "harm" : "unsupported";
  if (why === "budget") return "cap";
  return why.startsWith("step_failed:pack") ? "none-left" : "fault";
}

/** The ending a recorded day states, never a blank. */
export function dayEndingOf(outcome: string, reason: string | null): DayEnding {
  const stored = outcome === "no_page" ? (reason ?? "") : "", first = stored.split(";")[0]!, segment = first.split(":").slice(0, 2).join(":");
  // A day stored before the trail names its one topic's stop there instead.
  const day = Object.hasOwn(BY_SEGMENT, segment) ? BY_SEGMENT[segment]! : endingOfTry(first.replace(/^generate:/, ""));
  if (day !== "none-left" && day !== "cap") return day;
  // Running out of topics or of room is what followed: the first page stopped by its checks or the customer is why.
  const tries = [...stored.matchAll(/=([^;,]+)/g)].map((match) => endingOfTry(match[1]!));
  return tries.find((each) => each === "unsupported" || each === "harm" || each === "stopped") ?? (day === "cap" ? day : (tries.find((each) => each !== "none-left") ?? day));
}

/** Each of the site's dates `from`…`to` a due hour left with no page, with its ending. Throws when unreadable. */
export async function dayEndingsBetween(siteId: string, from: string, to: string): Promise<ReadonlyMap<string, DayEnding>> {
  const { data, error } = await publishDb().from<{ publish_date: string; outcome: string; reason: string | null }>("draft_days").select("publish_date, outcome, reason").eq("site_id", siteId).gte("publish_date", from).lte("publish_date", to).in("outcome", ["no_page", "failed"]);
  if (error !== null) throw new Error(error.message);
  return new Map((data ?? []).map((row) => [row.publish_date, dayEndingOf(row.outcome, row.reason)]));
}
