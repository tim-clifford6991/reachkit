// BUILD §4.2 — start, then sweep, then release, then send: one sequence per address at a time, in
// delivery order, at most three touches a domain (a free first page goes on weekly, `weekly.ts`), and none for an address that opted out or bought.
// Why a lead may rightly get no follow-ups:
// 1. A waiting sequence past its deadline is dropped forever, swept first on every run. Releasing
//    it breaks the bound that no follow-up reaches an address more than 14 days after its page was
//    delivered.
// 2. A re-delivery starts nothing: an existing `(lower(email), domain)` sequence in any state blocks a second, which would make six mails.
// The 14 days are arithmetic over pins in `src/lib/config/constants.ts`; a literal 24, 72, 168, 3 or 7 in this file would be a defect.
import {
  NURTURE_H,
  NURTURE_MAX_TOUCHES,
  SEQUENCE_START_DEADLINE_DAYS,
} from "@/lib/config/constants";
import { buildNurture, type NurtureTouch } from "../templates/nurture";
import { buildFlowNote, type FlowNote } from "../templates/first-page/flow";
import { sendEmail } from "../send";
import { noteUnsent } from "../unsent";
import { sendCheckoutMails } from "./checkout";
import { hoursAfter } from "./clock";
import { afterNote, heldForLastDay, newestOf, owesRetry, paceAllows, sendDeadlineMails, skipMark, toldMark } from "./deadline";
import { accountStore } from "@/lib/account/store";
import { finishedPage } from "@/lib/free-page/store";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { isOver, isPaused } from "./passed";
import { noteFacts } from "./report";
import { leadStore, type LeadRow } from "./store";
import { normaliseAddress, suppressionState } from "./suppress";
import { sendWeekly } from "./weekly";

function log(a: Record<string, unknown>): void {
  // Ids, transition, touch index and outcomes; never an address or a page body.
  console.log(JSON.stringify({ event: "lead_sequence", ...a }));
}

/** Keyed by `(lower(email), domain)`: a second delivery starts nothing, nor does a suppressed
 * address. The partial unique index refuses the second, not a racy pre-check; a rejected write is
 * success with no effect. */
export async function scheduleSequence(a: {
  email: string;
  domain: string;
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
  // The index refuses a second row, not a reset of the one that has the sequence.
  if (forDomain.some((lead) => lead.sequence_state !== null)) return;
  const delivered = forDomain
    .filter((lead) => lead.page_delivered_at !== null)
    .sort((left, right) => (left.page_delivered_at ?? "") < (right.page_delivered_at ?? "") ? 1 : -1);

  const target = delivered[0];
  if (target === undefined) {
    log({ outcome: "not-started", domain, reason: "no-delivered-page" });
    return;
  }

  const patched = await leadStore().patchLead(target.id, { sequence_state: "waiting" });

  if (patched.ok) {
    log({ leadId: target.id, domain, outcome: "waiting" });
    return;
  }

  // The index refusing a second sequence is working as intended.
  log({
    leadId: target.id,
    domain,
    outcome: patched.conflict ? "already-has-a-sequence" : "not-started",
    rule: patched.conflict ? "REQ-010 c13 (ADR-041)" : "store-refused",
  });
}

/** The leads in these states, or `only` those of the one domain the owner's walk moves. */
async function leadsIn(states: Parameters<ReturnType<typeof leadStore>["leadsInSequenceState"]>[0], only?: string): ReturnType<ReturnType<typeof leadStore>["leadsInSequenceState"]> {
  const read = await leadStore().leadsInSequenceState(states);
  return !read.ok || only === undefined ? read : { ...read, leads: read.leads.filter((lead) => lead.domain === only) };
}

/** The nurture job's body: its steps, in this order only, in one place. A deadline mail goes first, so a touch due the same day waits. */
export async function advanceSequences(now: Date, only?: string): Promise<{
  dropped: number;
  released: number;
  sent: number;
}> {
  const deadline = only === undefined ? await sendDeadlineMails(now) : 0;
  await start(now, only);
  const dropped = await sweep(now, only);
  const released = await release(now, only);
  const sent = await sendDueTouches(now, only);
  // Last and outside the notes' count and pace, so it holds none of them up.
  const checkout = only === undefined ? await sendCheckoutMails(now) : 0;
  return { dropped, released, sent: deadline + sent + checkout };
}

/** Before the steps: every delivered page still inside its start deadline with no sequence, so a read that fails one hour is asked the next. */
async function start(now: Date, only?: string): Promise<void> {
  const read = await leadsIn([null], only);
  if (!read.ok) throw new Error("leads unreadable: start");
  const since = now.getTime() - SEQUENCE_START_DEADLINE_DAYS * DAY_MS;
  for (const { email, domain, converted_at, first_page_state, page_delivered_at } of read.leads) {
    if (first_page_state !== "sent" || page_delivered_at === null || converted_at !== null) continue;
    if (Date.parse(page_delivered_at) >= since) await scheduleSequence({ email, domain });
  }
}

/** Step 1: `waiting` rows past `SEQUENCE_START_DEADLINE_DAYS` go to `dropped`, first and on every run, so the stored state is true. No path back. */
async function sweep(now: Date, only?: string): Promise<number> {
  const store = leadStore();
  const read = await leadsIn(["waiting"], only);
  if (!read.ok) throw new Error("leads unreadable: sweep");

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

/** Step 2: ends the free pages a newer request took over; then, for each address with nothing running, its oldest `waiting` row by delivery, never for a suppressed address. */
async function release(now: Date, only?: string): Promise<number> {
  const store = leadStore();
  const read = await leadsIn(["waiting", "running"], only);
  if (!read.ok) throw new Error("leads unreadable: release");

  const byAddress = new Map<string, LeadRow[]>();
  for (const lead of read.leads) {
    const address = lead.email.toLowerCase();
    const bucket = byAddress.get(address);
    if (bucket === undefined) byAddress.set(address, [lead]);
    else bucket.push(lead);
  }

  let released = 0;
  for (const [address, leads] of byAddress) {
    // The newest request takes over: an older free page's mails end with it, and today's report keeps its own notes.
    const newest = newestOf(leads);
    const passed = leads.filter((lead) => lead.flow && lead.id !== newest?.id);
    const ended = await Promise.all(passed.map((lead) => store.patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null })));
    if (ended.some((patched) => !patched.ok)) continue;
    const open = leads.filter((lead) => !passed.includes(lead));
    if (open.some((lead) => lead.sequence_state === "running")) continue;

    const waiting = open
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

/** Step 3: every `running` row whose touch is due, measured from `sequence_started_at` (24, 72 and
 * 168 hours). Through `advanceLead`, as the `lead/nurture` job is, so the two cannot disagree on
 * what a touch does. */
async function sendDueTouches(now: Date, only?: string): Promise<number> {
  if (heldForLastDay(now)) return 0;
  const store = leadStore();
  const read = await leadsIn(["running"], only);
  if (!read.ok) throw new Error("leads unreadable: touches");

  let sent = 0;
  for (const lead of read.leads) {
    // The sweep asks the stored clock; the job is told by its event's arrival.
    if (lead.next_touch_at === null) continue;
    if (new Date(lead.next_touch_at).getTime() > now.getTime()) continue;
    // A touch waits, still due, while the address was mailed too lately about any of its leads.
    const address = await store.leadsForAddress(lead.email);
    if (!address.ok || !paceAllows(address.leads, now) || owesRetry(address.leads, now)) continue;
    if (only === undefined && isPaused(lead)) continue;
    // One lead's trouble is its own, and its touch is still owed.
    const outcome = await advanceLead(lead, now).catch((error: unknown) => {
      console.error(JSON.stringify({ event: "lead_sequence", leadId: lead.id, outcome: "failed", detail: String(error) }));
      return touchNotSent(lead, "failed");
    });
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
        /** Not running: never started, dropped, stopped or finished. */
        | "not-running"
        /** They bought. */
        | "converted"
        /** They opted out. */
        | "suppressed"
        /** The report was taken down, or the website is a customer's. */
        | "removed"
        /** Three touches have gone, and only a free first page goes on. */
        | "finished"
        /** The lead's report gives this touch no fact: counted as done, nothing sent. */
        | "nothing-to-say"
        /** The opt-out could not be read or the seam refused; the reason is stored and the touch is still owed until its tries are used. */
        | "not-sent";
    };

/** A touch that did not go is still owed, and tried each hour until its tries are used; then the sequence stops. */
async function touchNotSent(lead: LeadRow, reason: string): Promise<TouchOutcome> {
  const stopped = await noteUnsent(`nurture/${lead.id}/${lead.touch_count + 1}`, reason);
  if (stopped) await leadStore().patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null });
  log({ leadId: lead.id, domain: lead.domain, outcome: stopped ? "stopped" : "touch-not-sent", reason });
  return { advanced: false, reason: "not-sent" };
}

/** One lead, one touch, run by the sweep. */
async function advanceLead(lead: LeadRow, now: Date): Promise<TouchOutcome> {
  const store = leadStore();

  if (lead.sequence_state !== "running") {
    return { advanced: false, reason: "not-running" };
  }

  // Stops on convert, with its cause, so the stored state is true.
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

  const over = await isOver(lead);
  if (over === null) return touchNotSent(lead, "removal-unreadable");
  if (over) {
    await store.patchLead(lead.id, { sequence_state: "stopped", next_touch_at: null });
    log({ leadId: lead.id, domain: lead.domain, outcome: "stopped", cause: "removed" });
    return { advanced: false, reason: "removed" };
  }

  const touch = (lead.touch_count + 1) as NurtureTouch;
  if (touch > NURTURE_MAX_TOUCHES && !lead.flow) {
    await store.patchLead(lead.id, { sequence_state: "finished", next_touch_at: null });
    return { advanced: false, reason: "finished" };
  }

  if (suppression === "unreadable") return touchNotSent(lead, "suppression-unreadable");

  if (touch > NURTURE_MAX_TOUCHES) {
    const week = await sendWeekly(lead, now);
    if (week.did === "failed") return touchNotSent(lead, week.reason);
    if (week.did === "taken") return { advanced: false, reason: "nothing-to-say" };
    await store.patchLead(lead.id, week.patch);
    log({ leadId: lead.id, domain: lead.domain, outcome: week.did === "told" ? "week-sent" : "week-rests", touch });
    return week.did === "told" ? { advanced: true, touch, nextTouchAt: new Date(week.patch.next_touch_at as string) } : { advanced: false, reason: "nothing-to-say" };
  }

  // Reads only: a failed one leaves its part out, and holds the touch only where the report or its page was not read and nothing else leads.
  const facts = lead.flow ? null : await noteFacts(lead);
  const mail: FlowNote | null = facts === null ? buildFlowNote({ lead, touch, at: now, page: await finishedPage(lead.scan_id) }) : buildNurture({ email: lead.email, domain: lead.domain, touch, at: now, facts });
  if (mail === null && facts?.unread) return touchNotSent(lead, "report-unreadable");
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
    reasonVars: mail.reasonVars,
    optOut: mail.optOut,
  });

  if (result?.sent === false) return touchNotSent(lead, result.reason);

  const count = lead.touch_count + 1;
  const next = afterNote(lead, count, now);
  const mark = mail === null ? skipMark(touch) : mail.told === undefined ? null : toldMark(mail.told);
  await store.patchLead(lead.id, {
    touch_count: count,
    ...next,
    ...(mark !== null ? { deadline_mails: { ...lead.deadline_mails, [mark]: now.toISOString() } } : {}),
  });
  log({ leadId: lead.id, domain: lead.domain, outcome: mail === null ? "touch-skipped" : "touch-sent", touch: count });
  if (mail === null) return { advanced: false, reason: "nothing-to-say" };
  return { advanced: true, touch: count, nextTouchAt: next.next_touch_at == null ? null : new Date(next.next_touch_at) };
}
