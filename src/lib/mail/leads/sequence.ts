// BUILD §4.2 — sweep, then release, then send: one sequence per address at a time, in delivery order, at most three touches a domain,
// and none for an address that opted out or bought. Read ADR-041 before "fixing" a lead who got no follow-ups:
// 1. A waiting sequence past its deadline is dropped forever, swept first on every run. Releasing it breaks REQ-010's bound that no
//    follow-up reaches an address more than 14 days after its page was delivered.
// 2. A re-delivery starts nothing: an existing `(lower(email), domain)` sequence in any state blocks a second, which would make six mails.
// The 14 days are arithmetic over pins in `src/lib/config/constants.ts`; a literal 24, 72, 168, 3 or 7 in this file would be a defect.
import {
  NURTURE_H,
  NURTURE_MAX_TOUCHES,
  SEQUENCE_START_DEADLINE_DAYS,
} from "@/lib/config/constants";
import { isProduction } from "@/lib/config/now";
import { buildNurture, type NurtureTouch } from "../templates/nurture";
import { sendEmail } from "../send";
import { noteUnsent } from "../unsent";
import { hoursAfter } from "./clock";
import { lastSellingAt, sendDeadlineMails, skipMark } from "./deadline";
import { accountStore } from "@/lib/account/store";
import { placesTaken } from "@/lib/account/offer/places";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { noteFacts, openedCheckouts } from "./report";
import { leadStore, type LeadRow } from "./store";
import { normaliseAddress, suppressionState } from "./suppress";

function log(a: Record<string, unknown>): void {
  // Ids, transition, touch index and outcomes; never an address or a page body.
  console.log(JSON.stringify({ event: "lead_sequence", ...a }));
}

/** Keyed by `(lower(email), domain)`: a second delivery starts nothing (criterion 13), nor does a suppressed address (criterion 11).
 *  The partial unique index refuses the second, not a racy pre-check; a rejected write is success with no effect. */
export async function scheduleSequence(a: {
  email: string;
  domain: string;
  deliveredAt: Date;
}): Promise<void> {
  const email = normaliseAddress(a.email);
  const domain = a.domain.toLowerCase();

  // An unreadable opt-out is no opt-out: the sequence waits, and its release asks again.
  if ((await suppressionState(email)) === "suppressed") {
    log({ outcome: "not-started", domain, reason: "suppressed", rule: "REQ-010 c11" });
    return;
  }

  const read = await leadStore().leadsForAddress(email);
  if (!read.ok) {
    log({ outcome: "not-started", domain, reason: "store-unreadable" });
    return;
  }

  // An address that bought, as a lead or with no lead before it, is told nothing more about buying; an unreadable account read starts nothing.
  const account = await accountStore().accountByEmail(email);
  if (read.leads.some((lead) => lead.converted_at !== null) || !account.ok || account.account !== null) {
    log({ outcome: "not-started", domain, reason: "converted", rule: "REQ-010 c10" });
    return;
  }

  const forDomain = read.leads.filter((lead) => lead.domain === domain);
  const delivered = forDomain
    .filter((lead) => lead.page_delivered_at !== null)
    .sort((left, right) => (left.page_delivered_at ?? "") < (right.page_delivered_at ?? "") ? 1 : -1);

  const target = delivered[0];
  if (target === undefined) {
    log({ outcome: "not-started", domain, reason: "no-delivered-page" });
    return;
  }

  const patched = await leadStore().patchLead(target.id, {
    sequence_state: "waiting",
    page_delivered_at: a.deliveredAt.toISOString(),
  });

  if (patched.ok) {
    log({ leadId: target.id, domain, outcome: "waiting" });
    return;
  }

  // The index refusing a second sequence is criterion 13 working (ADR-041 landmine 2).
  log({
    leadId: target.id,
    domain,
    outcome: patched.conflict ? "already-has-a-sequence" : "not-started",
    rule: patched.conflict ? "REQ-010 c13 (ADR-041)" : "store-refused",
  });
}

/** The nurture job's body: four steps, in this order only, in one place. A deadline mail goes first, so a touch due the same day waits. */
export async function advanceSequences(now: Date): Promise<{
  dropped: number;
  released: number;
  sent: number;
}> {
  const deadline = await sendDeadlineMails(now);
  const dropped = await sweep(now);
  const released = await release(now);
  const sent = await sendDueTouches(now);
  return { dropped, released, sent: deadline + sent };
}

/** Step 1: `waiting` rows past `SEQUENCE_START_DEADLINE_DAYS` go to `dropped`, first and on every run, so the stored state is true. No path back. */
async function sweep(now: Date): Promise<number> {
  const store = leadStore();
  const read = await store.leadsInSequenceState(["waiting"]);
  if (!read.ok) return 0;

  let dropped = 0;
  for (const lead of read.leads) {
    if (lead.page_delivered_at === null) continue;
    const deadline = new Date(Date.parse(lead.page_delivered_at) + SEQUENCE_START_DEADLINE_DAYS * DAY_MS);
    if (deadline.getTime() >= now.getTime()) continue;

    const patched = await store.patchLead(lead.id, {
      sequence_state: "dropped",
      dropped_at: now.toISOString(),
      next_touch_at: null,
    });
    if (!patched.ok) continue;
    dropped += 1;
    log({
      leadId: lead.id,
      domain: lead.domain,
      outcome: "dropped",
      reason: "start deadline passed",
      rule: "REQ-010 c12 (ADR-041) — dropped forever; there is no path back to running",
    });
  }
  return dropped;
}

/** Step 2: for each address with nothing running, its oldest `waiting` row by delivery, never for a suppressed address. */
async function release(now: Date): Promise<number> {
  const store = leadStore();
  const read = await store.leadsInSequenceState(["waiting", "running"]);
  if (!read.ok) return 0;

  const byAddress = new Map<string, LeadRow[]>();
  for (const lead of read.leads) {
    const address = lead.email.toLowerCase();
    const bucket = byAddress.get(address);
    if (bucket === undefined) byAddress.set(address, [lead]);
    else bucket.push(lead);
  }

  let released = 0;
  for (const [address, leads] of byAddress) {
    if (leads.some((lead) => lead.sequence_state === "running")) continue;

    const waiting = leads
      .filter((lead) => lead.sequence_state === "waiting" && lead.page_delivered_at !== null)
      .sort((left, right) => (left.page_delivered_at ?? "").localeCompare(right.page_delivered_at ?? ""));

    const next = waiting[0];
    if (next === undefined) continue;

    // A sequence never begins before its own page was delivered.
    if (new Date(next.page_delivered_at as string).getTime() > now.getTime()) continue;

    if ((await suppressionState(address)) !== "send") {
      log({ leadId: next.id, domain: next.domain, outcome: "not-released", rule: "REQ-010 c11" });
      continue;
    }

    const patched = await store.patchLead(next.id, {
      sequence_state: "running",
      sequence_started_at: now.toISOString(),
      // A deadline mail sent before the release already counts as one of the three notes.
      next_touch_at: hoursAfter(now, NURTURE_H[0]).toISOString(),
    });
    if (!patched.ok) continue;
    released += 1;
    log({ leadId: next.id, domain: next.domain, outcome: "running" });
  }
  return released;
}

/** Step 3: every `running` row whose touch is due, measured from `sequence_started_at` (criterion 9: 24, 72 and 168 hours).
 *  Through `advanceLead`, as the `lead/nurture` job is, so the two cannot disagree on what a touch does. */
async function sendDueTouches(now: Date): Promise<number> {
  const store = leadStore();
  const read = await store.leadsInSequenceState(["running"]);
  if (!read.ok) return 0;

  // Stripe is listed once a run, and only once a touch is due.
  let opened: ReturnType<typeof openedCheckouts> | undefined;
  const checkouts = () => (opened ??= openedCheckouts(now));
  let sent = 0;
  for (const lead of read.leads) {
    // The sweep asks the stored clock; the job is told by its event's arrival.
    if (lead.next_touch_at === null) continue;
    if (new Date(lead.next_touch_at).getTime() > now.getTime()) continue;
    // One selling mail a day per address: a touch waits, still due, while another of the address's leads was mailed.
    const address = await store.leadsForAddress(lead.email);
    if (!address.ok || Math.max(...address.leads.map(lastSellingAt)) > now.getTime() - DAY_MS) continue;
    const outcome = await advanceLead(lead, now, null, checkouts);
    if (outcome.advanced) sent += 1;
  }
  return sent;
}

/** What one touch did; no arm pretends a mail went out that did not. */
export type TouchOutcome =
  | { advanced: true; touch: number; nextTouchAt: Date | null }
  | {
      advanced: false;
      reason:
        /** No such lead, or a store that could not be read. */
        | "no-lead"
        /** Not running: never started, dropped, stopped or finished. */
        | "not-running"
        /** Already recorded or not yet reached: per-touch dedupe, so a re-run sends nothing (REQ-010 c9). */
        | "already-recorded"
        /** REQ-010 c10 — they bought. */
        | "converted"
        /** REQ-010 c11 — they opted out. */
        | "suppressed"
        /** Three touches have gone; there is no fourth. */
        | "finished"
        /** The lead's report gives this touch no fact: counted as done, nothing sent. */
        | "nothing-to-say"
        /** The opt-out could not be read or the seam refused; the reason is stored and the touch is still owed until its tries are used. */
        | "not-sent";
    };

/** The touches, up to `touch`, that lead with a checkout opened in their window, so each opening is told once.
 *  This touch's window runs from the last selling mail to its due time; an earlier touch's is read from the schedule. */
function checkoutTouches(lead: LeadRow, touch: NurtureTouch, openings: readonly number[], now: Date): NurtureTouch[] {
  const started = new Date(lead.sequence_started_at ?? now.toISOString());
  const due = lead.next_touch_at === null ? now.getTime() : Date.parse(lead.next_touch_at);
  const told = (after: number, upTo: number) => openings.some((at) => at > after && at <= upTo);
  const end = (k: number) => (k === 0 ? -Infinity : hoursAfter(started, NURTURE_H[k - 1] as number).getTime());
  return ([1, 2, 3] as const).filter((k) => (k === touch ? told(lastSellingAt(lead), due) : k < touch && told(end(k - 1), end(k))));
}

/** A touch that did not go is still owed, and tried each hour until its tries are used; then the sequence stops. */
async function touchNotSent(lead: LeadRow, reason: string): Promise<TouchOutcome> {
  const stopped = await noteUnsent(`nurture/${lead.id}/${lead.touch_count + 1}`, reason);
  if (stopped) await leadStore().patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null });
  log({ leadId: lead.id, domain: lead.domain, outcome: stopped ? "stopped" : "touch-not-sent", reason });
  return { advanced: false, reason: "not-sent" };
}

/** One lead, one touch, run by the sweep and the job. `expected` is the caller's touch index (`null` for the sweep);
 *  `(leadId, touchIndex)` dedupes inside a sequence, whose key stays the `(lower(email), domain)` index. */
async function advanceLead(
  lead: LeadRow,
  now: Date,
  expected: number | null,
  checkouts: () => ReturnType<typeof openedCheckouts>
): Promise<TouchOutcome> {
  const store = leadStore();

  if (lead.sequence_state !== "running") {
    return { advanced: false, reason: "not-running" };
  }

  // REQ-010 c10, "stops on convert": stopped with its cause, so the stored state is true.
  if (lead.converted_at !== null) {
    await store.patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null });
    log({ leadId: lead.id, domain: lead.domain, outcome: "stopped", cause: "converted", rule: "REQ-010 c10" });
    return { advanced: false, reason: "converted" };
  }

  // An opt-out between runs stops the row, so the label converges on the fact.
  const suppression = await suppressionState(lead.email);
  if (suppression === "suppressed") {
    await store.patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null });
    log({ leadId: lead.id, domain: lead.domain, outcome: "stopped", cause: suppression, rule: "REQ-010 c11" });
    return { advanced: false, reason: "suppressed" };
  }

  // Touch `n` is sent while `touch_count` is `n`; any other index is a duplicate or out of order.
  if (expected !== null && expected !== lead.touch_count) {
    log({
      leadId: lead.id,
      domain: lead.domain,
      outcome: "touch-not-sent",
      reason: "already-recorded",
      touch: expected,
      at: lead.touch_count,
    });
    return { advanced: false, reason: "already-recorded" };
  }

  const touch = (lead.touch_count + 1) as NurtureTouch;
  if (touch > NURTURE_MAX_TOUCHES) {
    await store.patchLead(lead.id, { sequence_state: "finished", next_touch_at: null });
    return { advanced: false, reason: "finished" };
  }

  if (suppression === "unreadable") return touchNotSent(lead, "suppression-unreadable");

  // Reads only: a failed one leaves its part out, and holds the touch only where the report or its page was not read and nothing else leads. The places are production's count, as the deadline mails'.
  const checkout = checkoutTouches(lead, touch, (await checkouts())?.get(lead.scan_id) ?? [], now);
  const [facts, places] = await Promise.all([noteFacts(lead, checkout), isProduction() ? placesTaken() : null]);
  const mail = buildNurture({ email: lead.email, domain: lead.domain, touch, at: now, facts, left: places?.left ?? null });
  if (mail === null && facts.unread) return touchNotSent(lead, "report-unreadable");
  const result = mail === null ? null : await sendEmail({
    kind: "nurture",
    to: lead.email,
    event: `${lead.id}/${touch}`,
    subject: mail.subject,
    subjectVars: mail.subjectVars,
    preheader: mail.preheader,
    preheaderVars: mail.preheaderVars,
    blocks: mail.blocks,
    reason: mail.reason,
    optOut: mail.optOut,
  });

  if (result?.sent === false) return touchNotSent(lead, result.reason);

  const count = lead.touch_count + 1;
  const done = count >= NURTURE_MAX_TOUCHES;
  const started = new Date(lead.sequence_started_at ?? now.toISOString());
  // Criterion 9's offsets from the start, from `NURTURE_H`.
  const nextTouchAt = done ? null : hoursAfter(started, NURTURE_H[count] as number);
  await store.patchLead(lead.id, {
    touch_count: count,
    sequence_state: done ? "finished" : "running",
    next_touch_at: nextTouchAt === null ? null : nextTouchAt.toISOString(),
    ...(mail === null ? { deadline_mails: { ...lead.deadline_mails, [skipMark(touch)]: now.toISOString() } } : {}),
  });
  log({ leadId: lead.id, domain: lead.domain, outcome: mail === null ? "touch-skipped" : "touch-sent", touch: count });
  if (mail === null) return { advanced: false, reason: "nothing-to-say" };
  return { advanced: true, touch: count, nextTouchAt };
}

/** One lead's touch by its index, outside the tick: the job itself runs `advanceSequences`.
 *  The event's arrival is the due-ness: re-checking the stored clock would lose a touch to skew; the position check stops a double send. */
export async function advanceOneTouch(a: {
  leadId: string;
  touchIndex: number;
  now: Date;
}): Promise<TouchOutcome> {
  const read = await leadStore().readLead(a.leadId);
  if (!read.ok || read.lead === null) {
    log({ leadId: a.leadId, outcome: "touch-not-sent", reason: "no-lead" });
    return { advanced: false, reason: "no-lead" };
  }
  return advanceLead(read.lead, a.now, a.touchIndex, () => openedCheckouts(a.now));
}
