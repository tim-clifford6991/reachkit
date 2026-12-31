// BUILD §9 · SPEC §7 — the veto window, opened and closed by the clock: "An untouched draft publishes at window end on
// their domain." Each move is one call into the module that owns the rule.
// Opening (`enterReview`) is the draft tick's after a passing generation: stamp the deadline before the move, since the
// telling reads it, then enter review and tell the customer through `sendDraftReadyMail`.
// Closing (`dueApprovals`) is the hourly tick's: a due page that can publish is approved by the system and handed on;
// one that cannot stays in review, still stoppable and editable, and is asked again next hour.
// `publishDueAt` names the moment for one `publish/execute`, which re-enters through `dueApproval`; the tick is the backstop.
import { VETO } from "@/lib/config/constants";
import { isOwnerSite } from "@/lib/account/owner";
import { addDays, DAY_MS } from "@/lib/scan/weekly/week";
import { outsideOf } from "../ceilings";
import { dbAdmin, type Json } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { dayOver, keepsDate, localDateOf, publishDateAtOrAfter, reviewDeadline } from "../settings/clock";
import { settingsOf } from "../settings/pair";
import { readPublishingSettings } from "../settings";
import { failedGuard, machineDraftFor, transition } from "../machine";
import { firstDeadline, firstPageToCome, STOP_MS } from "../publishable/first";
import { becomesPublishable, publishMoment } from "../publishable/predicate";
import { publishableAndDue } from "../publishable/rule";
import { HELD_STATES } from "../switch";
import type { Actor, DestinationKind } from "../types";
import { heldWord, type HeldBy } from "./claim";

/** One page ready for its attempt, shaped as a due retry is. */
export interface DueApproval {
  readonly draftId: string;
  readonly destinationId: string;
  /** Why it cannot publish now: the page keeps its state and no attempt is made. */
  readonly held?: HeldBy;
}

export type ReviewEntry =
  /** In review with its window open; `told` is whether the draft-ready mail left, which holds nothing. `day` is a first page's date, where it moved. */
  | { readonly kind: "entered"; readonly told: boolean; readonly day?: string }
  | { readonly kind: "not_entered"; readonly reason: "no_draft" | "not_generating" | "hard_rules" | "no_destination" | "moved" };

const OPENED_BY: Actor = { kind: "system", job: "draft/generate" };
const MS_PER_HOUR = 3_600_000;
const CLOSED_BY: Actor = { kind: "system", job: "publish/execute" };

interface DestinationRow {
  id: string;
  site_id: string;
  kind: DestinationKind;
  sites?: { domain: string | null } | null;
}

/** The site's live destination — at most one, by the partial unique index. */
async function liveDestination(siteId: string): Promise<DestinationRow | null> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("id, site_id, kind, sites(domain)")
    .eq("site_id", siteId)
    .is("deleted_at", null)
    .limit(1);
  if (error !== null || data === null) return null;
  return (data[0] ?? null) as DestinationRow | null;
}

/** `generating → in_review`, with its window and its telling; any other state is left. With a customer
 *  as `by`, it opens from `needs_attention` (SPEC §7): the stopped page now passes every hard rule. */
export async function enterReview(a: { draftId: string; at: Date; by?: Actor; windowless?: boolean; until?: string }): Promise<ReviewEntry> {
  const by = a.by ?? OPENED_BY;
  const from = by.kind === "customer" ? "needs_attention" : "generating";
  const draft = await machineDraftFor(a.draftId);
  if (draft === null) return { kind: "not_entered", reason: "no_draft" };
  if (draft.state !== from) return { kind: "not_entered", reason: "not_generating" };
  // The edge has no guard; the battery's record is the condition.
  if (!draft.hardRulesPassed) return { kind: "not_entered", reason: "hard_rules" };

  // With no destination there is nothing true to tell.
  if ((await liveDestination(draft.siteId)) === null) return { kind: "not_entered", reason: "no_destination" };

  // The owner's own sites take 0 h from `OWNER_EMAILS`, never from a setting, so no customer can choose it.
  const hours = (await isOwnerSite(draft.siteId)) ? 0 : draft.governing.vetoHours > 0 ? draft.governing.vetoHours : VETO.defaultHours;
  // A fact's correction is no day's page: it takes no date, and at 0 h or windowless goes at the next publish time.
  const correction = draft.outside === "correction";
  const settings = settingsOf(draft.governing);
  const first = draft.outside === undefined && hours > 0 && (draft.first === true || (await firstPageToCome(draft.siteId))) ? await metaOf(a.draftId) : null;
  const deadline =
    first !== null
      ? firstDeadline(a.at, hours, first.free_page === true)
      : correction && a.until !== undefined
        ? // A price's correction waits for the price to end, on the site's clock and UTC's, however long the window.
          new Date(Math.max(a.at.getTime(), dayOver(a.until, draft.governing.timezone).getTime()))
        : correction && (hours === 0 || a.windowless === true)
          ? a.at
          : reviewDeadline(a.at, hours, draft.scheduledFor ?? null, settings);
  // The next page takes a later day than the first, and one that leaves it its whole window: the days until then are kept free.
  const next_from = [addDays(localDateOf(deadline, settings), 1), publishDateAtOrAfter(new Date(a.at.getTime() + hours * MS_PER_HOUR), settings)].sort()[1]!;
  const stamped = await dbAdmin()
    .from("drafts")
    .update({ veto_deadline: deadline.toISOString(), ...(first === null ? {} : { meta: { ...first, first_page: true, next_from } }) })
    .eq("id", a.draftId)
    .eq("state", from);
  if (stamped.error !== null) {
    throw new Error(`publish/window: could not stamp the veto deadline: ${stamped.error.message}`);
  }

  // The first page is dated the day its window ends; any other keeps a date still to come, and takes one where it has none.
  const day = first === null ? null : await dateFirst(a.draftId, localDateOf(deadline, settings));
  if (first === null && draft.outside === undefined && !keepsDate(a.at, draft.scheduledFor ?? null, settings)) await takeDate(a.draftId, publishDateAtOrAfter(deadline, settings));

  const moved = await transition(a.draftId, "in_review", by, { at: a.at });
  if (!moved.ok) return { kind: "not_entered", reason: "moved" };

  return { kind: "entered", told: !isMailed(draft.outside) || (await tell(a.draftId, a.at)), ...(day === null || day === draft.scheduledFor ? {} : { day }) };
}

/** A first page that waited for the website goes live at the next hour that leaves time to stop it, and is dated that
 *  day, once connected; so does the free page its customer put live after another was the first, as the first to go out.
 *  With other pages waiting all keep their dates, since pages go out by date; the free page still gets its time to stop it. */
export async function connectWaitingFirst(siteId: string, now: Date): Promise<void> {
  const { data, error } = await dbAdmin().from("drafts").select("id, state, scheduled_for, veto_deadline, first:meta->first_page, free:meta->free_page").eq("site_id", siteId).in("state", ["in_review", "approved"]).not("scheduled_for", "is", null);
  if (error !== null) throw new Error(`publish/window: could not read the waiting first page: ${error.message}`);
  const page = data.find((row) => row.free === true) ?? data[0], alone = data.length === 1, at = firstDeadline(now, 0, true);
  if (page === undefined || page.state !== "in_review" || page.veto_deadline === null || !(page.free === true || (alone && page.first === true))) return;
  const settings = await readPublishingSettings(siteId);
  // A page with a later time keeps it, unless the free page's leaves too little time to stop it.
  const left = publishMoment(new Date(page.veto_deadline), page.scheduled_for, settings, page.first === true).getTime() - now.getTime();
  if (left >= STOP_MS || (left > 0 && page.free !== true)) return;
  // As a first page it goes at that hour and not at the next publish time; one behind an earlier page waits its turn.
  const leads = page.first !== true && data.every((row) => row.scheduled_for! >= page.scheduled_for!);
  const stamp = { veto_deadline: at.toISOString(), ...(leads ? { meta: { ...(await metaOf(page.id)), first_page: true } } : {}) };
  const moved = await dbAdmin().from("drafts").update(stamp).eq("id", page.id).eq("state", "in_review");
  if (moved.error !== null) throw new Error(`publish/window: could not stamp the veto deadline: ${moved.error.message}`);
  await keepStopLink(page.id, now);
  if (!alone) return;
  const day = await dateFirst(page.id, localDateOf(at, settings));
  if (day !== page.scheduled_for) await (await import("../daily")).moveDraftDay({ siteId, from: page.scheduled_for!, to: day, at: now });
}

/** Dates a first page by the local day it goes live, sooner or later than the day it was written for, and returns its date. */
async function dateFirst(draftId: string, day: string): Promise<string> {
  const { error } = await dbAdmin().from("drafts").update({ scheduled_for: day }).eq("id", draftId);
  if (error === null) return day;
  if (error.code !== UNIQUE_VIOLATION) throw new Error(`publish/window: could not date the page: ${error.message}`);
  await takeDate(draftId, day);
  const { data } = await dbAdmin().from("drafts").select("scheduled_for").eq("id", draftId).single();
  return data?.scheduled_for ?? day;
}

/** The page's own record, which its stamp as the first page is added to. */
async function metaOf(draftId: string): Promise<Record<string, Json | undefined>> {
  const { data, error } = await dbAdmin().from("drafts").select("meta").eq("id", draftId).single();
  if (error !== null) throw new Error(`publish/window: could not read the page's record: ${error.message}`);
  return (data.meta ?? {}) as Record<string, Json | undefined>;
}

/** Whether a page is told by the draft-ready mail: a day's page or the customer's own edit, never a version ReachKit made. */
const isMailed = (outside: ReturnType<typeof outsideOf>): boolean => outside === undefined || outside === "edit";

/** The draft-ready mail, once per pair; a failure keeps its reason and returns `false`, never a throw. */
async function tell(draftId: string, at: Date): Promise<boolean> {
  const { sendDraftReadyMail } = await import("@/lib/mail/draft-ready");
  const outcome = await sendDraftReadyMail({ draftId, at }).catch((error: unknown) => ({
    sent: false as const,
    reason: String(error),
  }));
  if (outcome.sent || outcome.reason === "preference-off" || outcome.reason === "already-told") return true;
  await keepUnsent(draftId, outcome.reason, at);
  return false;
}

/** Why the mail has not left. It carries no `pair`, so the page still reads as untold; it never replaces a record of a mail that left. */
async function keepUnsent(draftId: string, unsent: string, at: Date): Promise<void> {
  const told = { mailed: false, unsent, at: at.toISOString() };
  const { error } = await dbAdmin().from("drafts").update({ told }).eq("id", draftId).is("told", null);
  if (error !== null) console.warn(JSON.stringify({ event: "draft_ready_unsent", draftId, reason: unsent }));
}

const UNIQUE_VIOLATION = "23505";

/** The row takes its publish day `from`, or the first later date no page of the site holds: an
 * undated row (its date went to a replacement, SPEC §7) or one whose date has gone by. A row at
 * `from` or later keeps its date. */
async function takeDate(draftId: string, from: string): Promise<void> {
  const dayBefore = addDays(from, -1);
  dates: for (let day = 0; day < 31; day++) {
    const date = addDays(from, day);
    for (const undated of [true, false]) {
      const row = dbAdmin().from("drafts").update({ scheduled_for: date }).eq("id", draftId);
      const taken = await (undated ? row.is("scheduled_for", null) : row.lte("scheduled_for", dayBefore));
      if (taken.error === null) continue;
      if (taken.error.code !== UNIQUE_VIOLATION) {
        throw new Error(`publish/window: could not date the page: ${taken.error.message}`);
      }
      continue dates;
    }
    return;
  }
}

interface WaitingRow {
  id: string;
  site_id: string;
  state: string;
  veto_deadline: string | null;
  told?: { unsent?: string } | null;
  scheduled_for: string | null;
  transitions: unknown;
  correction?: unknown;
}

const WAITING_COLUMNS = "id, site_id, state, veto_deadline, told, scheduled_for, transitions, correction:meta->correction";

/** Pages due now: in review with the window run out (approved here where it can publish, else `held`) or approved. One
 *  day's page a site is approved a pass, so the pages a pause kept back go out one a day, each stoppable until its own. */
export async function dueApprovals(now: Date): Promise<readonly DueApproval[]> {
  const waiting = await everyRow(() =>
    dbAdmin().from("drafts").select(WAITING_COLUMNS).in("state", ["in_review", "approved"]).order("scheduled_for", { ascending: true }).order("id")
  );
  if (waiting.error !== null) {
    throw new Error(`publish/window: could not read the pages in review: ${waiting.error.message}`);
  }

  const due: DueApproval[] = [];
  const rows = waiting.data ?? [];
  // The day is the earliest-dated page's that can go out or is not due yet; one that cannot never blocks the pages behind it.
  const dayTaken = new Set<string>();
  for (const row of rows as WaitingRow[]) {
    const daysPage = outsideOf(row) === undefined;
    const page = await approveIfDue(row, now, daysPage && dayTaken.has(row.site_id));
    if (page !== null) due.push(page);
    const goes = page === null ? row.state === "in_review" && row.veto_deadline !== null : page.held === undefined;
    if (daysPage && goes) dayTaken.add(row.site_id);
  }

  console.log(JSON.stringify({ event: "publish_window_sweep", waiting: rows.length, due: due.length }));
  return due;
}

/** One waiting page, approved if its window ran out and it can publish, and handed back when due; otherwise `null`. */
async function approveIfDue(row: WaitingRow, now: Date, dayTaken = false): Promise<DueApproval | null> {
  const windowOpen = row.state === "in_review" && (row.veto_deadline === null || new Date(row.veto_deadline) > now);
  const destination = await liveDestination(row.site_id);
  // Disconnected since it entered review: it returns once the customer reconnects.
  if (destination === null) {
    if (row.state === "in_review" && !windowOpen) await keepStopLink(row.id, now);
    return null;
  }

  // Window still open: the one moment a missed mail is worth retrying; a version outside the day's pages is never mailed.
  if (windowOpen) {
    if (isMailed(outsideOf(row))) await tell(row.id, now);
    return null;
  }

  const draft = await machineDraftFor(row.id);
  if (draft === null || draft.state !== row.state) return null;
  if (!publishableAndDue(draft, now)) return null;

  if (draft.state === "in_review") {
    if (draft.atOnce === true && (await (await import("@/lib/fact-changes/stop")).setAsideMoved({ siteId: row.site_id, correction: row.correction, now }))) return null;
    // Asked last, so a page the site's own state holds is told by that; imported at the call, as it reaches the model seam.
    if (!dayTaken && (await failedGuard(draft, "approved", CLOSED_BY, now)) === undefined && !(await (await import("./repeat")).readBesideLive(row.id))) {
      await keepStopLink(row.id, now);
      return { draftId: row.id, destinationId: destination.id, held: "live_unread" };
    }
    const approved = dayTaken ? null : await transition(row.id, "approved", CLOSED_BY, { at: now });
    if (approved === null || !approved.ok) {
      if (approved !== null && approved.failedGuard === undefined) return null;
      await keepStopLink(row.id, now);
      const held = approved === null ? "ceiling_day" : await heldWord(approved.failedGuard, row.site_id, now);
      return { draftId: row.id, destinationId: destination.id, held };
    }
    // After the approval, which one run wins, so the owner is told once.
    if (draft.told === null && isMailed(draft.outside)) {
      const reason = row.told?.unsent ?? "not-tried";
      await keepUnsent(row.id, reason, now);
      await (await import("@/lib/mail/ops/incident")).reportIncident({ occasion: "mail-unsent", draftId: row.id, reason });
    }
  } else {
    const guard = await failedGuard(draft, "publishing", CLOSED_BY, now);
    if (guard !== undefined) return { draftId: row.id, destinationId: destination.id, held: await heldWord(guard, row.site_id, now) };
  }
  return { draftId: row.id, destinationId: destination.id };
}

/** The mailed stop link expires with the window, so a held page's is kept open past the next hourly ask. */
async function keepStopLink(draftId: string, now: Date): Promise<void> {
  const { error } = await dbAdmin()
    .from("drafts")
    .update({ veto_token_expires_at: new Date(now.getTime() + DAY_MS).toISOString() })
    .eq("id", draftId)
    .not("veto_token_hash", "is", null);
  if (error !== null) console.warn(JSON.stringify({ event: "stop_link_not_kept", draftId }));
}

/** The sweep's read for one page, asked by a scheduled `publish/execute`, with the same conditions and approval. */
export async function dueApproval(draftId: string, now: Date): Promise<DueApproval | null> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select(WAITING_COLUMNS)
    .eq("id", draftId)
    .in("state", ["in_review", "approved"])
    .limit(1);
  if (error !== null) {
    throw new Error(`publish/window: could not read the page in review: ${error.message}`);
  }
  const row = data?.[0];
  if (row === undefined || (row.scheduled_for !== null && (await olderWaits(row.site_id, row.scheduled_for)))) return null;
  return approveIfDue(row as WaitingRow, now);
}

/** Whether an earlier-dated page of the site still waits: the hourly tick then sends both, oldest first. */
async function olderWaits(siteId: string, date: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id")
    .eq("site_id", siteId)
    .in("state", [...HELD_STATES])
    .lt("scheduled_for", date)
    .limit(1);
  return error !== null || (data ?? []).length > 0;
}

/** The moment a page's attempt falls due, and where it goes. */
export interface PublishDue {
  readonly draftId: string;
  readonly destinationId: string;
  readonly at: Date;
  readonly domain: string | null;
}

/** When a page first becomes publishable and due, or `null` with no such moment or nowhere to go; reads only. */
export async function publishDueAt(draftId: string): Promise<PublishDue | null> {
  const draft = await machineDraftFor(draftId);
  if (draft === null || (draft.state !== "in_review" && draft.state !== "approved")) return null;
  const answer = becomesPublishable(draft);
  if (!answer.publishable) return null;
  const destination = await liveDestination(draft.siteId);
  if (destination === null) return null;
  return { draftId, destinationId: destination.id, at: answer.at, domain: destination.sites?.domain ?? null };
}
