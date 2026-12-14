// SPEC §6, §7 — whose a live page is: the customer edited it, stopped a refresh of it, or took it down, read off the
// draft's transitions (§9's `published → unpublished` with the customer as actor and reason `take_down`). Derived here
// alone, so the put-back window, the machine's one guard, readiness and the planners cannot disagree.
import { TAKE_DOWN, TOPIC_REST_DAYS } from "@/lib/config/constants";
import type { State, TransitionRecord, UnpublishOutcome } from "../types";

/** The reason a customer's take-down is recorded under. */
export const TAKE_DOWN_REASON = "take_down";
/** The reason the customer's put-back is recorded under. */
export const PUT_BACK_REASON = "put_back";

const DAY_MS = 86_400_000;

function asRecords(transitions: unknown): readonly Partial<TransitionRecord>[] {
  return Array.isArray(transitions) ? (transitions as Partial<TransitionRecord>[]) : [];
}

function isTakeDown(record: Partial<TransitionRecord> | undefined): boolean {
  return record?.to === "unpublished" && record.reason === TAKE_DOWN_REASON && record.actor?.kind === "customer";
}

/** Whether the customer ever took this page down, put back since or not; such a page is never refreshed or re-checked. */
export function takenDownByCustomer(transitions: unknown): boolean {
  return asRecords(transitions).some(isTakeDown);
}

/** Whose a live page is: the customer edited it, took it down and put it back, or stopped a refresh of it. */
export type Hold = "edited" | "taken_down" | "stopped";

/** One address as every hold and refresh row spells it. */
export const addressKey = (url: string): string => url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[#?].*$/, "").replace(/\/+$/, "");

/** The customer's hold on a live version at `url`, or `null` where it is ReachKit's to change. Pure. */
export function holdOf(version: { meta?: unknown; transitions?: unknown; url: string }, stopped: ReadonlySet<string>): Hold | null {
  if (typeof (version.meta as { first_edited_at?: unknown } | null | undefined)?.first_edited_at === "string") return "edited";
  return takenDownByCustomer(version.transitions) ? "taken_down" : stopped.has(addressKey(version.url)) ? "stopped" : null;
}

/** The addresses whose refresh the customer stopped; a row the system dismissed is not a stop. */
export async function stoppedRefreshes(siteId: string): Promise<Set<string>> {
  const { data, error } = await (await import("../db")).publishDb().from<{ target_ref: string | null }>("opportunities").select("target_ref").eq("site_id", siteId).eq("type", "refresh_page").eq("stopped", true);
  if (error !== null) throw new Error(`stopped refreshes of ${siteId}: ${error.message}`);
  return new Set((data ?? []).flatMap((row) => (row.target_ref === null ? [] : [addressKey(row.target_ref)])));
}

/** `holdOf` for one site's live versions, its stopped addresses read once. */
export const holdsOf = async (siteId: string) => ((stopped: ReadonlySet<string>) => (version: Parameters<typeof holdOf>[0]) => holdOf(version, stopped))(await stoppedRefreshes(siteId));

/** The hold a system move of this draft crosses: an update's is the newest live version at its address, unless the draft
 *  was saved after it copied the live meta (edit mark included); any other move's is its own. Unreadable reads as held. */
export async function holdFor(draftId: string, to: State): Promise<Hold | null> {
  try {
    const [{ publishDb }, { storedAddressesNow }] = await Promise.all([import("../db"), import("../destinations/hosted/store")]);
    const draft = (await publishDb().from<{ site_id: string; meta: { first_edited_at?: unknown; correction?: { at?: unknown } } | null; transitions: unknown; opportunities: { family: string | null; target_ref: string | null } | null }>("drafts").select("site_id, meta, transitions, opportunities(family, target_ref)").eq("id", draftId).single()).data;
    if (draft === null) return "edited";
    const [now, stopped, live] = await Promise.all([
      storedAddressesNow(draft.site_id),
      stoppedRefreshes(draft.site_id),
      publishDb().from<{ draft_id: string; live_url: string; drafts: { meta: unknown; transitions: unknown } | null }>("publications").select("draft_id, live_url, drafts(meta, transitions)").eq("site_id", draft.site_id).not("published_at", "is", null).not("live_url", "is", null).is("unpublished_at", null).order("published_at", { ascending: true }),
    ]);
    if (live.error !== null) return "edited";
    if (to !== "publishing") return holdOf({ ...draft, url: now(live.data?.find((row) => row.draft_id === draftId)?.live_url ?? "") }, stopped);
    const target = typeof draft.meta?.correction?.at === "string" ? draft.meta.correction.at : draft.opportunities?.family === "improve" ? draft.opportunities.target_ref : null;
    const newest = target == null ? undefined : live.data?.filter((row) => addressKey(now(row.live_url)) === addressKey(now(target))).at(-1);
    const saved = (meta: unknown) => (meta as { last_saved_at?: unknown } | null | undefined)?.last_saved_at;
    if (newest === undefined || (typeof draft.meta?.first_edited_at === "string" && saved(draft.meta) !== saved(newest.drafts?.meta))) return null;
    return holdOf({ ...newest.drafts, url: now(newest.live_url) }, stopped);
  } catch {
    return "edited";
  }
}

/** `TAKE_DOWN.PUT_BACK_DAYS` after a last move that is the customer's take-down; otherwise `null`. */
export function putBackUntil(transitions: unknown): Date | null {
  const records = asRecords(transitions);
  const last = records[records.length - 1];
  if (!isTakeDown(last) || typeof last?.at !== "string") return null;
  const at = Date.parse(last.at);
  return Number.isNaN(at) ? null : new Date(at + TAKE_DOWN.PUT_BACK_DAYS * DAY_MS);
}

/** Whether a put-back is open at `now`. */
export function canPutBack(transitions: unknown, now: Date): boolean {
  const until = putBackUntil(transitions);
  return until !== null && now.getTime() < until.getTime();
}

/** The outcomes after which the page can stand at the same address again: hosted only, since re-publishing a WordPress
 *  post is a call ADR-084 decision 1 keeps out of that client. */
export const RESTORABLE: readonly UnpublishOutcome[] = Object.freeze(["removed"] as const);

/** What the page's own screen draws: a live page with *Stop this page*, or
 *  one its customer stopped, with *Put it back* while the window is open on
 *  a hosted page; `null` for any other page. */
export type TakeDownStanding =
  | { kind: "live" }
  | { kind: "stopped"; wordpress: boolean; putBackUntil: Date | null }
  | null;

export function takeDownStanding(a: {
  state: State;
  transitions: unknown;
  /** Whether a publication of this draft is live at an address. */
  live: boolean;
  unpublishOutcome: UnpublishOutcome | null;
  now: Date;
}): TakeDownStanding {
  if (a.state === "published") return a.live ? { kind: "live" } : null;
  const records = asRecords(a.transitions);
  if (a.state !== "unpublished" || !isTakeDown(records[records.length - 1])) return null;
  const until = putBackUntil(a.transitions);
  const open = a.unpublishOutcome !== null && RESTORABLE.includes(a.unpublishOutcome) && until !== null && a.now.getTime() < until.getTime();
  return { kind: "stopped", wordpress: a.unpublishOutcome === "returned_to_draft", putBackUntil: open ? until : null };
}

/** The topics of pages the system withdrew rest for `TOPIC_REST_DAYS`, as a skipped draft's do; the page is
 *  down whether or not the rows could be written. */
export async function restWithdrawn(
  deps: { rest: (draftIds: readonly string[], until: Date) => Promise<void> },
  draftIds: readonly string[],
  at: Date
): Promise<void> {
  try {
    await deps.rest(draftIds, new Date(at.getTime() + TOPIC_REST_DAYS * 86_400_000));
  } catch (error) {
    console.log(JSON.stringify({ event: "withdrawn_topic_rest_failed", draftIds, because: String(error) }));
  }
}
