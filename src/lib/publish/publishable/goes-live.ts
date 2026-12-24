// BUILD §9 — the one answer to "when does this page go live, or what holds it", read by every screen and mail. It reports
// what the publish guards would answer and refuses nothing itself; each fact stays its own module's.
import { SITE_HOLDS, type PageHold, type SiteHold } from "@/lib/presentation/stopped";
import { dbAdmin } from "@/lib/db";
import { claimNow } from "@/lib/generate/claims/outstanding";
import { listHash } from "@/lib/generate/claims/hash";
import { readRecordedVerdict } from "@/lib/generate/record";
import type { DraftRow } from "@/lib/generate/store";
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
  /** `checksPassed` of its row; `null` where that could not be read. */
  passed: boolean | null;
}

/** A moment still ahead, or what holds the page; neither for a page not on its way or with no moment to name. */
export type GoesLive = { at: Date; held: null } | { at: null; held: PageHold | null };

export function goesLive(page: GoingPage, settings: PublishingSettings, hold: SiteHold | null, now: Date): GoesLive {
  if (!ON_ITS_WAY.includes(page.state as State)) return { at: null, held: null };
  const held = hold !== "reachkit_stopped" && page.passed === false ? "checks" : (hold ?? (page.passed === null ? "unread" : null));
  if (held !== null || page.vetoDeadline === null) return { at: null, held };
  const at = publishMoment(page.vetoDeadline, page.scheduledFor, settings);
  return at > now ? { at, held: null } : { at: null, held: null };
}

type Checked = Pick<DraftRow, "claim_check"> & { hard_rules_passed?: boolean | null };

/** Whether the page's text may publish: its rules recorded as passed, and its claims against the never-claim list as it
 *  stands now, as the hand-off judges them. `null` where the list could not be read. */
export function checksPassed(row: Checked & Pick<DraftRow, "title" | "body_md" | "meta">, neverClaim: readonly string[] | null): boolean | null {
  if (row.hard_rules_passed !== true) return false;
  return neverClaim === null ? null : claimNow(row, neverClaim)?.state === "passed";
}

/** The same answer for many pages. Only a page last checked against an older list needs its text, read in one query. */
export async function withChecks<R extends Checked & { id: string; state: string }>(rows: readonly R[], neverClaim: readonly string[] | null): Promise<(R & { passed: boolean | null })[]> {
  const hash = neverClaim === null ? null : listHash(neverClaim);
  const outdated = (row: R): boolean => {
    const verdict = readRecordedVerdict(row.claim_check);
    return hash !== null && row.hard_rules_passed === true && ON_ITS_WAY.includes(row.state as State) && verdict !== null && verdict.state !== "unrun" && verdict.listHash !== hash;
  };
  const ids = rows.filter(outdated).map((row) => row.id);
  const read = ids.length === 0 ? null : await dbAdmin().from("drafts").select("id, title, body_md, meta").in("id", ids);
  const texts = new Map((read?.data ?? []).map((text) => [text.id, text]));
  return rows.map((row) => {
    const text = texts.get(row.id);
    const unread = text === undefined && ids.includes(row.id);
    return { ...row, passed: unread ? null : checksPassed({ title: null, body_md: null, meta: null, ...text, hard_rules_passed: row.hard_rules_passed, claim_check: row.claim_check }, neverClaim) };
  });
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
