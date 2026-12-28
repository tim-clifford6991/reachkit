// SPEC §6, §7 — whose a live page is: the customer edited it, stopped a refresh of it, or took it down, read off the
// draft's transitions (§9's `published → unpublished` with the customer as actor and reason `take_down`). Derived here
// alone, so the put-back window, the machine's one guard, readiness and the planners cannot disagree.
import { ERASURE_DAYS, TAKE_DOWN } from "@/lib/config/constants";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { State, TransitionRecord, UnpublishOutcome } from "../types";

/** The reasons the customer's take-down and put-back are recorded under. */
export const TAKE_DOWN_REASON = "take_down";
export const PUT_BACK_REASON = "put_back";
/** The reason a deleted account's pages are taken down under: they come back with the account, and only with it. */
export const ACCOUNT_DELETED_REASON = "account_deleted";

function asRecords(transitions: unknown): readonly Partial<TransitionRecord>[] {
  return Array.isArray(transitions) ? (transitions as Partial<TransitionRecord>[]) : [];
}

function isTakeDown(record: Partial<TransitionRecord> | undefined): boolean {
  return record?.to === "unpublished" && record.reason === TAKE_DOWN_REASON && record.actor?.kind === "customer";
}

/** Whether the page's last move is its account's deletion. */
export function wentWithAccount(transitions: unknown): boolean {
  const last = asRecords(transitions).at(-1);
  return last?.to === "unpublished" && last.reason === ACCOUNT_DELETED_REASON && last.actor?.kind === "customer";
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
  const { data, error } = await (await import("@/lib/db")).dbAdmin().from("opportunities").select("target_ref").eq("site_id", siteId).eq("type", "refresh_page").eq("stopped", true);
  if (error !== null) throw new Error(`stopped refreshes of ${siteId}: ${error.message}`);
  return new Set((data ?? []).flatMap((row) => (row.target_ref === null ? [] : [addressKey(row.target_ref)])));
}

/** `holdOf` for one site's live versions, its stopped addresses read once. */
export const holdsOf = async (siteId: string) => ((stopped: ReadonlySet<string>) => (version: Parameters<typeof holdOf>[0]) => holdOf(version, stopped))(await stoppedRefreshes(siteId));

/** The hold a system move of this draft crosses: an update's is the newest live version at its address, unless the draft
 *  was saved after it copied the live meta (edit mark included). Unreadable reads as held. */
export async function holdFor(draftId: string): Promise<Hold | null> {
  try {
    const { dbAdmin } = await import("@/lib/db");
    const draft = (await dbAdmin().from("drafts").select("site_id, meta, opportunities(family, target_ref)").eq("id", draftId).single()).data;
    if (draft === null) return "edited";
    const [stopped, live] = await Promise.all([
      stoppedRefreshes(draft.site_id),
      dbAdmin().from("publications").select("draft_id, live_url, drafts(meta, transitions)").eq("site_id", draft.site_id).not("published_at", "is", null).not("live_url", "is", null).is("unpublished_at", null).order("published_at", { ascending: true }),
    ]);
    if (live.error !== null) return "edited";
    const meta = draft.meta as { first_edited_at?: unknown; correction?: { at?: unknown; from?: unknown; link?: unknown; unlinked?: unknown } } | null;
    const target = typeof meta?.correction?.at === "string" ? meta.correction.at : draft.opportunities?.family === "improve" ? draft.opportunities.target_ref : null;
    const newest = target == null ? undefined : live.data?.filter((row) => addressKey(row.live_url!) === addressKey(target)).at(-1);
    if ((meta?.correction?.link ?? meta?.correction?.unlinked) !== undefined && newest?.draft_id !== meta?.correction?.from) return "edited"; // Its words were since replaced.
    const saved = (meta: unknown) => (meta as { last_saved_at?: unknown } | null | undefined)?.last_saved_at;
    if (newest === undefined || (typeof meta?.first_edited_at === "string" && saved(meta) !== saved(newest.drafts?.meta))) return null;
    return holdOf({ ...newest.drafts, url: newest.live_url! }, stopped);
  } catch {
    return "edited";
  }
}

/** `TAKE_DOWN.PUT_BACK_DAYS` after a last move that is the customer's take-down, or the days a deleted account is kept; otherwise `null`. */
export function putBackUntil(transitions: unknown): Date | null {
  const records = asRecords(transitions);
  const last = records[records.length - 1];
  const days = isTakeDown(last) ? TAKE_DOWN.PUT_BACK_DAYS : wentWithAccount(transitions) ? ERASURE_DAYS : null;
  if (days === null || typeof last?.at !== "string") return null;
  const at = Date.parse(last.at);
  return Number.isNaN(at) ? null : new Date(at + days * DAY_MS);
}

/** Whether a put-back is open at `now`. */
export function canPutBack(transitions: unknown, now: Date): boolean {
  const until = putBackUntil(transitions);
  return until !== null && now.getTime() < until.getTime();
}

/** What the page's own screen draws: a live page with *Stop this page*, or
 *  one its customer stopped, with *Put it back* while the window is open;
 *  `null` for any other page. */
export type TakeDownStanding =
  | { kind: "live" }
  | { kind: "stopped"; putBackUntil: Date | null }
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
  const open = a.unpublishOutcome === "removed" && until !== null && a.now.getTime() < until.getTime();
  return { kind: "stopped", putBackUntil: open ? until : null };
}

