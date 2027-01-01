// BUILD §9 — the one answer to "when does this page go live, or what holds it", read by every screen and mail. It reports
// what the publish guards would answer and refuses nothing itself; each fact stays its own module's.
import { SITE_HOLDS, type PageHold, type SiteHold } from "@/lib/presentation/stopped";
import { dbAdmin } from "@/lib/db";
import { claimNow } from "@/lib/generate/claims/outstanding";
import { listHash } from "@/lib/generate/claims/hash";
import { readRecordedVerdict } from "@/lib/generate/record";
import { generateStore, type DraftRow } from "@/lib/generate/store";
import { readHomepage } from "@/lib/market/homepage-store";
import { ceilingRoom } from "../ceilings";
import { addressWaiting, readLiveDestinations } from "../destinations/store";
import type { PublishingSettings } from "../settings/settings";
import { publishingSwitch } from "../switch";
import type { State } from "../types";
import { nextHour, publishMoment } from "./predicate";

/** The states of a page that goes live on its own. */
const ON_ITS_WAY: readonly State[] = ["in_review", "approved", "publishing", "failed"];

export interface GoingPage {
  state: string;
  vetoDeadline: Date | null;
  /** The page's own day; a window never moves it. */
  scheduledFor: string | null;
  /** `checksPassed` of its row; `null` where that could not be read. */
  passed: boolean | null;
  /** Whether it is the customer's first page, as its row was stamped entering review. */
  first: boolean;
}

/** Whether a draft's own record has it go out as its window ends, not at the publish time: the customer's first page, or
 *  the correction of a price that ends. */
export const firstPage = (meta: unknown): boolean => {
  const held = meta as { first_page?: unknown; correction?: { until?: unknown } | null } | null;
  return held?.first_page === true || held?.correction?.until !== undefined;
};

/** A moment still ahead, or what holds the page; neither for a page not on its way or with no moment to name. */
export type GoesLive = { at: Date; held: null } | { at: null; held: PageHold | null };

export function goesLive(page: GoingPage, settings: PublishingSettings, hold: SiteHold | null, now: Date, overdue: string | null): GoesLive {
  if (!ON_ITS_WAY.includes(page.state as State)) return { at: null, held: null };
  const held = hold !== "reachkit_stopped" && page.passed === false ? "checks" : (hold ?? (page.passed === null ? "unread" : null));
  if (held !== null || page.vetoDeadline === null || (waitsItsTurn(page.scheduledFor, overdue) && !(page.first && page.scheduledFor === overdue))) return { at: null, held };
  const at = publishMoment(page.vetoDeadline, page.scheduledFor, settings, page.first);
  if (at > now) return { at, held: null };
  // Nothing is ahead of a first page, so once it may go live the next tick sends it.
  return { at: page.first && (page.state === "in_review" || page.state === "approved") ? nextHour(now) : null, held: null };
}

/** Pages go out one a day, oldest first, so an overdue page and every one dated after it have no time to state. */
export const waitsItsTurn = (date: string | null, overdue: string | null): boolean => overdue !== null && date !== null && date >= overdue;

/** The day of the site's earliest page that can publish and will miss its time, or `null`: one already past it, or one due
 *  on a day whose one publish is used. A page its own checks hold keeps none back. An unread list answers "", before every day, so no page states a time. */
export async function overdueDay(siteId: string, settings: PublishingSettings, neverClaim: readonly string[] | null, now: Date): Promise<string | null> {
  const room = await ceilingRoom(siteId, now);
  const until = !room.room && room.blockedBy === "day" ? new Date(room.nextFreeAt.getTime() - 1) : now;
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, state, scheduled_for, veto_deadline, hard_rules_passed, claim_check, first:meta->first_page")
    .eq("site_id", siteId)
    .in("state", [...ON_ITS_WAY])
    .not("scheduled_for", "is", null)
    .lte("veto_deadline", until.toISOString());
  if (error !== null) return "";
  const late = (await withChecks(data, neverClaim)).filter((row) => row.passed !== false && row.veto_deadline !== null && publishMoment(new Date(row.veto_deadline), row.scheduled_for, settings, row.first === true) <= until);
  return late.map((row) => row.scheduled_for ?? "").sort()[0] ?? null;
}

/** The site's never-claim list, or `null` where it could not be read. */
export const neverClaimOf = (siteId: string): Promise<readonly string[] | null> => generateStore().siteFacts(siteId).then((site) => site?.doNotClaim ?? null, () => null);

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

/** What holds every page of the site now, or `null`. Our own stop is the kill switch alone, as the publisher asks it: a
 *  day at its spend ceiling writes nothing new and still sends what is written. */
export async function siteHold(siteId: string): Promise<SiteHold | null> {
  const [stop, access, destinations, on] = await Promise.all([
    import("@/jobs/kill-switch").then((kill) => kill.killSwitchEngaged()),
    import("@/lib/account/billing").then((billing) => billing.accessCause(siteId)),
    readLiveDestinations(siteId),
    publishingSwitch(siteId).catch(() => null),
  ]);
  const rows = destinations.error === null ? destinations.data : null;
  const waiting = rows !== null && rows.every(addressWaiting);
  // By its mark, since a homepage has no name at first; `undefined` is unread, and never told as theirs to connect.
  const home = waiting ? await readHomepage(siteId).catch(() => undefined) : null;
  const holds: Record<SiteHold, boolean> = {
    reachkit_stopped: stop,
    unpaid: access === "past_due",
    ended: access === "ended",
    homepage_waiting: waiting && home != null,
    address_waiting: waiting && home === null,
    publishing_paused: on === false,
    destination_broken: rows !== null && !waiting && !rows.some((row) => row.health === "ok"),
    unread: access === "unreadable" || rows === null || on === null || home === undefined,
  };
  return SITE_HOLDS.find((hold) => holds[hold]) ?? null;
}
