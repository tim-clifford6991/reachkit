// BUILD §9 — the one answer to "when does this page go live, or what holds it", read by every screen and mail. It reports
// what the publish guards would answer and refuses nothing itself; each fact stays its own module's.
import { SITE_HOLDS, type PageHold, type SiteHold } from "@/lib/presentation/stopped";
import { readRecordedVerdict } from "@/lib/generate/record";
import { addressWaiting, readLiveDestinations } from "../destinations/store";
import type { PublishingSettings } from "../settings/settings";
import { publishingSwitch } from "../switch";
import type { State } from "../types";
import { publishMoment } from "./predicate";

/** The states of a page that goes live on its own. */
const ON_ITS_WAY: readonly State[] = ["in_review", "approved", "publishing", "failed"];

export interface GoingPage {
  state: string;
  vetoDeadline: Date | null;
  /** The page's own day; a window never moves it. */
  scheduledFor: string | null;
  /** `checksPassed` of its row. */
  passed: boolean;
}

/** A moment still ahead, or what holds the page; neither for a page not on its way or with no moment to name. */
export type GoesLive = { at: Date; held: null } | { at: null; held: PageHold | null };

export function goesLive(page: GoingPage, settings: PublishingSettings, hold: SiteHold | null, now: Date): GoesLive {
  if (!ON_ITS_WAY.includes(page.state as State)) return { at: null, held: null };
  const held = hold === "reachkit_stopped" || page.passed ? hold : "checks";
  if (held !== null || page.vetoDeadline === null) return { at: null, held };
  const at = publishMoment(page.vetoDeadline, page.scheduledFor, settings);
  return at > now ? { at, held: null } : { at: null, held: null };
}

/** Whether the row's text may publish: its rules and its claims both recorded as passed. */
export function checksPassed(row: { hard_rules_passed?: boolean | null; claim_check?: unknown }): boolean {
  return row.hard_rules_passed === true && readRecordedVerdict(row.claim_check)?.state === "passed";
}

/** What holds every page of the site now, or `null`. `stopped` is a caller's own reading of ReachKit's stop. */
export async function siteHold(siteId: string, at: Date = new Date(), stopped?: boolean): Promise<SiteHold | null> {
  const [stop, access, destinations, on] = await Promise.all([
    stopped ?? workStopped(at).catch(() => null),
    import("@/lib/account/billing").then((billing) => billing.accessCause(siteId)),
    readLiveDestinations(siteId),
    publishingSwitch(siteId).catch(() => null),
  ]);
  const rows = destinations.error === null ? destinations.data : null;
  const waiting = rows !== null && rows.every(addressWaiting);
  const holds: Record<SiteHold, boolean> = {
    reachkit_stopped: stop === true,
    unpaid: access === "past_due",
    ended: access === "ended",
    address_waiting: waiting,
    publishing_paused: on === false,
    destination_broken: rows !== null && !waiting && !rows.some((row) => row.health === "ok"),
    unread: stop === null || access === "unreadable" || rows === null || on === null,
  };
  return SITE_HOLDS.find((hold) => holds[hold]) ?? null;
}

/** The kill switch, or the day's spend at its ceiling; `null` where the spend could not be read. */
async function workStopped(at: Date): Promise<boolean | null> {
  const [{ killSwitchEngaged }, daily] = await Promise.all([import("@/jobs/kill-switch"), import("@/lib/costs/daily")]);
  if (await killSwitchEngaged()) return true;
  const [spent, ceiling] = await Promise.all([daily.readDaySpendCents(at), daily.readDayCeilingCents(at)]);
  return spent === null ? null : daily.ceilingReached(spent, ceiling);
}
