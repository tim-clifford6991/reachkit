// SPEC §7 *No day is silent*: a day a due hour left with no page states its stored reason in one fixed sentence.
import type { HardRule } from "@/lib/generate/rules/types";
import { dbAdmin } from "@/lib/db";
import { readHomepage } from "@/lib/market/homepage-store";
import { addDays, localDay, siteZone } from "@/lib/scan/weekly/week";

/** What a day with no page can have ended on; each is the key `calendar.day.reason.<ending>`. */
export type DayEnding = "unsupported" | "harm" | "cap" | "not-connected" | "none-left" | "fault" | "stopped" | "after-first" | "setup-day";
/** What a screen says of a day: a homepage we keep is never the customer's to connect. */
export type DayReason = DayEnding | "homepage-waiting";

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

/** The dates around the site's first page that no hour records, each with why it is empty: from joining to the day setup
 *  was finished, or the next one where the first page crossed midnight, and from the first page to the next page's first day. */
async function daysAroundFirst(siteId: string): Promise<[string, DayEnding][]> {
  const { data, error } = await dbAdmin().from("drafts").select("scheduled_for, next_from:meta->>next_from, sites(created_at, setup_completed_at, timezone)").eq("site_id", siteId).not("meta->>next_from", "is", null).limit(1);
  if (error !== null) throw new Error(error.message);
  const row = data[0], first = row?.scheduled_for, site = row?.sites;
  if (row === undefined || first == null || row.next_from === null) return [];
  const between = (from: string, before: string, why: DayEnding) => {
    const days: [string, DayEnding][] = [];
    for (let day = from; day < before; day = addDays(day, 1)) days.push([day, why]);
    return days;
  };
  const after = between(addDays(first, 1), row.next_from, "after-first");
  if (site?.created_at == null) return after;
  const zone = siteZone(site.timezone), joined = localDay(new Date(site.created_at), zone), done = localDay(new Date(site.setup_completed_at ?? site.created_at), zone);
  return [...between(joined, [first, addDays(done, first === addDays(done, 2) ? 2 : 1)].sort()[0]!, "setup-day"), ...after];
}

/** Each of the site's dates `from`…`to` a due hour left with no page, with its ending, and each empty day around the
 *  first page, which no hour records. Throws when unreadable. */
export async function dayEndingsBetween(siteId: string, from: string, to: string): Promise<ReadonlyMap<string, DayReason>> {
  const [{ data, error }, around] = await Promise.all([
    dbAdmin().from("draft_days").select("publish_date, outcome, reason").eq("site_id", siteId).gte("publish_date", from).lte("publish_date", to).in("outcome", ["no_page", "failed"]),
    daysAroundFirst(siteId),
  ]);
  if (error !== null) throw new Error(error.message);
  const joined = around.find(([, why]) => why === "setup-day")?.[0];
  const endings = new Map<string, DayReason>(around.filter(([day]) => day >= from && day <= to));
  for (const row of data ?? []) {
    const ending = dayEndingOf(row.outcome!, row.reason);
    // A recorded ending is what happened, and wins; but on the day a customer joined, a website not yet connected is setup.
    if (row.publish_date !== joined || ending !== "not-connected") endings.set(row.publish_date, ending);
  }
  const unconnected = [...endings].filter(([, why]) => why === "not-connected");
  if (unconnected.length > 0 && (await readHomepage(siteId)) !== null) for (const [day] of unconnected) endings.set(day, "homepage-waiting");
  return endings;
}
