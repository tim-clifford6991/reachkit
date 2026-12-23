// BUILD §9 — the day's ceiling, in the customer's own zone, else UTC.
// BUILD §14 guardrail 7 — autopilot rate limits, independent of the monthly cap.
// §9: hard limits regardless of settings, so the limit comes from the pin and no per-site column that could hold a
// rate is read, and nothing here returns a rate. A refusal is a hold naming the ceiling and when it lifts.
import { addDays, startOfDay } from "date-fns";
import { RATE_LIMITS } from "@/lib/config/constants";
import { inZone, siteZone } from "@/lib/scan/weekly/week";
import { publishDb } from "../db";

/** The instant the customer's calendar day containing `at` begins; a skipped midnight is the day's first instant. */
export function startOfLocalDay(at: Date, timeZone: string): Date {
  return new Date(+startOfDay(inZone(at, timeZone)));
}

/** The instant the next local day begins: the day ceiling's `nextFreeAt`. */
export function startOfNextLocalDay(at: Date, timeZone: string): Date {
  return new Date(+startOfDay(addDays(startOfDay(inZone(at, timeZone)), 1)));
}

/** `unreadable` holds, since "none known" is not "none went out"; it writes nothing and the next tick asks again. */
export type CeilingRoom =
  | { room: true }
  | { room: false; blockedBy: "day"; nextFreeAt: Date }
  | { room: false; blockedBy: "unreadable" };

/** Room to publish now? A site with no zone counts its day in UTC, so a missing zone never holds a page. */
export async function ceilingRoom(siteId: string, at: Date): Promise<CeilingRoom> {
  const timeZone = await siteTimeZone(siteId);
  if (timeZone === UNREADABLE) return unreadable(siteId, "sites");

  // The page on its way out is read first: one that lands in between is then in the count.
  const going = await dayPageGoingOut(siteId);
  if (going === UNREADABLE) return unreadable(siteId, "drafts");
  // A page counts even if later unpublished: the day it went out is used. A fact's correction is no day's page.
  const published = await publishedSince(siteId, startOfLocalDay(at, timeZone));
  if (published === UNREADABLE) return unreadable(siteId, "publications");

  if (going || published.length >= RATE_LIMITS.publishesPerDay) {
    return { room: false, blockedBy: "day", nextFreeAt: startOfNextLocalDay(at, timeZone) };
  }
  return { room: true };
}

/** A version that is no day's page (SPEC §7): undated, and the customer's edit of a live page, a changed fact's
 *  correction or a link to a newer page. */
export function outsideOf(row: { scheduled_for?: string | null; correction?: unknown; transitions?: unknown }): "correction" | "link" | "edit" | undefined {
  if (row.scheduled_for != null) return undefined;
  if (row.correction != null) return (row.correction as { link?: unknown }).link === undefined ? "correction" : "link";
  const moves = Array.isArray(row.transitions) ? (row.transitions as { reason?: unknown }[]) : [];
  return moves.some((move) => move?.reason === "live_edit") ? "edit" : undefined;
}

const UNREADABLE = Symbol("unreadable");

/** A ceiling that cannot be counted holds, and says why in the log. */
function unreadable(siteId: string, table: string): CeilingRoom {
  console.warn(JSON.stringify({ event: "publish_ceiling_unreadable", siteId, table }));
  return { room: false, blockedBy: "unreadable" };
}

/** A read that errored is `UNREADABLE`. */
async function siteTimeZone(siteId: string): Promise<string | typeof UNREADABLE> {
  const { data, error } = await publishDb()
    .from<{ timezone: string | null }>("sites")
    .select("timezone")
    .eq("id", siteId)
    .limit(1);
  if (error !== null || data === null) return UNREADABLE;
  return siteZone(data[0]?.timezone);
}

/** Whether a day's page of the site is being delivered now, which no count of published pages shows yet. */
async function dayPageGoingOut(siteId: string): Promise<boolean | typeof UNREADABLE> {
  const { data, error } = await publishDb()
    .from<Parameters<typeof outsideOf>[0]>("drafts")
    .select("scheduled_for, transitions, correction:meta->correction")
    .eq("site_id", siteId)
    .eq("state", "publishing");
  if (error !== null || data === null) return UNREADABLE;
  return data.some((row) => outsideOf(row) === undefined);
}

async function publishedSince(siteId: string, from: Date): Promise<Date[] | typeof UNREADABLE> {
  const { data, error } = await publishDb()
    .from<{ published_at: string | null; drafts?: Parameters<typeof outsideOf>[0] | null }>("publications")
    .select("published_at, drafts(scheduled_for, transitions, correction:meta->correction)")
    .eq("site_id", siteId)
    .gte("published_at", from.toISOString());
  if (error !== null || data === null) return UNREADABLE;
  return data
    .filter((row) => outsideOf(row.drafts ?? {}) === undefined)
    .map((row) => row.published_at)
    .filter((value): value is string => typeof value === "string")
    .map((value) => new Date(value));
}
