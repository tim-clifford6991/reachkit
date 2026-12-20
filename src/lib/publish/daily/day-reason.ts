// SPEC §7 *No day is silent*: a day a due hour left with no page states its stored reason in one fixed sentence.
import type { CopyKey } from "@/lib/presentation/copy";
import { publishDb } from "../db";

/** §0's five stops, then the endings the day store records besides them. */
export type DayEnding = "duplicate" | "not-for-you" | "unsupported" | "harm" | "cap" | "not-connected" | "none-left" | "fault" | "stopped" | "paused";
export const dayReasonKey = (ending: DayEnding): CopyKey => `calendar.day.reason.${ending}`;

/** A stored reason's first segment, to its first two `:` parts, as the day's writer composes it. */
const BY_SEGMENT: Readonly<Record<string, DayEnding>> = { waiting_for_address: "not-connected", "review:no_destination": "not-connected", "generate:no_opportunity": "none-left", "generate:no_room": "cap", "generate:no_own_facts": "unsupported", "generate:customer_stop": "stopped" };

/** The ending a recorded day states; a fault, and any reason not named above, is the fault, never a blank. */
export function dayEndingOf(outcome: string, reason: string | null): DayEnding {
  // What follows `;` is the topics tried and a ceiling, never the day's ending.
  const first = outcome === "no_page" ? (reason ?? "").split(";")[0]!.split(":").slice(0, 2).join(":") : "";
  return Object.hasOwn(BY_SEGMENT, first) ? BY_SEGMENT[first]! : "fault";
}

/** Each of the site's dates `from`…`to` a due hour left with no page, with its ending. Throws when unreadable. */
export async function dayEndingsBetween(siteId: string, from: string, to: string): Promise<ReadonlyMap<string, DayEnding>> {
  const { data, error } = await publishDb().from<{ publish_date: string; outcome: string; reason: string | null }>("draft_days").select("publish_date, outcome, reason").eq("site_id", siteId).gte("publish_date", from).lte("publish_date", to).in("outcome", ["no_page", "failed"]);
  if (error !== null) throw new Error(error.message);
  return new Map((data ?? []).map((row) => [row.publish_date, dayEndingOf(row.outcome, row.reason)]));
}
