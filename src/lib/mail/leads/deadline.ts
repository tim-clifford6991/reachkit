// The launch's three deadline mails: one of each per address, inside its lead's three notes, never two selling mails a day,
// and only inside each mail's window while the launch runs. The mark on the lead is claimed before the send, so a re-run sends nothing twice.
import { accountStore } from "@/lib/account/store";
import { SALES } from "@/lib/account/offer/launch";
import { isOwnerEmail } from "@/lib/account/owner";
import { LAST_HOURS_MS, NURTURE_H, NURTURE_MAX_TOUCHES, OPENING_MAIL_UNTIL } from "@/lib/config/constants";
import { isProduction } from "@/lib/config/now";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { buildDeadline, type DeadlineMail } from "../templates/nurture/deadline";
import { sendOnce } from "../once";
import { sendEmail } from "../send";
import { isCheckoutMark } from "./checkout";
import { hoursAfter } from "./clock";
import { notePageOf } from "./report";
import { leadStore, type DeadlineLead, type LeadRow } from "./store";

const HOUR_MS = 3_600_000;
/** A mail that names the time left is first tried in its first hour; a failed try gets one more later that day. */
const DATED_LATE_MS = HOUR_MS;

function log(a: Record<string, unknown>): void {
  console.log(JSON.stringify({ event: "deadline_mail", ...a }));
}

/** The two dated mails, as instants from the launch's one end. */
function datedMails(): readonly { mail: DeadlineMail; at: number }[] {
  const ends = SALES[0].ends;
  return [
    { mail: "three", at: ends - LAST_HOURS_MS },
    { mail: "last", at: ends - DAY_MS },
  ];
}

/** The dated mail whose day `at` falls in, if any. */
function datedToday(at: number): { mail: DeadlineMail; at: number } | undefined {
  return datedMails().find(({ at: start }) => at >= start && at < start + DAY_MS);
}

/** When the opening-day mail first went, which starts its 24 hours; `null` before the first send. */
function openedAt(leads: readonly DeadlineLead[]): number | null {
  const sent = leads.map((lead) => lead.deadline_mails.open).filter((at): at is string => at !== undefined).map(Date.parse);
  return sent.length === 0 ? null : Math.min(...sent);
}

/** The mark of a dated mail whose first try failed: the day's one more try is owed, and it is no selling mail. */
const missedMark = (mail: DeadlineMail): string => `missed-${mail}`;
const isMissedMark = (mail: string): boolean => mail.startsWith("missed-");

/** Whether an address still owes today's one more try of a dated mail: until it goes, no note takes the day's one selling mail. */
export function owesRetry(leads: readonly Pick<LeadRow, "deadline_mails">[], now: Date): boolean {
  const today = datedToday(now.getTime());
  return today !== undefined && leads.some((lead) => lead.deadline_mails[missedMark(today.mail)] !== undefined) && leads.every((lead) => lead.deadline_mails[today.mail] === undefined);
}

/** The mark of a touch counted as done with no mail sent, so it is never read as a selling mail. */
export const skipMark = (touch: number): string => `skip${touch}`;

/** The touches of this lead that were skipped unsent, as their marks. */
const skipsOf = (lead: Pick<LeadRow, "deadline_mails">): string[] => NURTURE_H.map((_, at) => skipMark(at + 1)).filter((mark) => lead.deadline_mails[mark] !== undefined);

/** The newest selling mail this lead was sent, nurture or deadline, read from its stored clock. */
export function lastSellingAt(lead: Pick<LeadRow, "deadline_mails" | "touch_count" | "sequence_started_at">): number {
  // The checkout mail is no note: it is not in `touch_count` and holds no note back.
  const notes = Object.entries(lead.deadline_mails).filter(([mail]) => !isCheckoutMark(mail) && !isMissedMark(mail));
  const skips = skipsOf(lead);
  const marks = notes.flatMap(([mail, at]) => (skips.includes(mail) ? [] : [Date.parse(at)]));
  const sentAt = NURTURE_H.filter((_, at) => !skips.includes(skipMark(at + 1)));
  const nurtured = lead.touch_count - notes.length;
  const touch =
    lead.sequence_started_at !== null && nurtured > 0
      ? hoursAfter(new Date(lead.sequence_started_at), sentAt[Math.min(nurtured, sentAt.length) - 1] as number).getTime()
      : 0;
  return Math.max(touch, ...marks);
}

/** Follow-ups wait through the day before the last-day mail: one sent then would block it, and it is never sent late. */
export function heldForLastDay(now: Date): boolean {
  const last = SALES[0].ends - DAY_MS;
  return isProduction() && now.getTime() >= last - DAY_MS && now.getTime() < last;
}

/** The lead an address's mail is about: its newest finished report with a note left, a skipped one being no note, never a test site's.
 *  The 3-days mail never takes the third place, which is the last day's. */
function target(leads: readonly DeadlineLead[], testDomains: ReadonlySet<string>, mail: DeadlineMail): DeadlineLead | null {
  const most = mail === "three" ? NURTURE_MAX_TOUCHES - 1 : NURTURE_MAX_TOUCHES;
  const open = leads.filter((lead) => lead.touch_count - skipsOf(lead).length < most && !testDomains.has(lead.domain.toLowerCase()));
  return open.sort((left, right) => right.scanned_at.localeCompare(left.scanned_at))[0] ?? null;
}

/** Sends the mail due at `now`, if any, to every address owed it; returns how many went. */
export async function sendDeadlineMails(now: Date): Promise<number> {
  const at = now.getTime();
  // Only production opens the launch: dev shares the database, and a fixture's clock is no opening day.
  if (!isProduction() || at >= SALES[0].ends) return 0;

  const dated = datedMails();
  const openUntil = Date.parse(OPENING_MAIL_UNTIL);
  const today = datedToday(at);
  // Past its first hour, a dated mail is only the one more try owed to an address whose first try failed.
  const retry = today !== undefined && at >= today.at + DATED_LATE_MS;
  const due = today?.mail ?? (at < openUntil ? "open" : null);
  // The hour after a window closes: a mail no lead carries was dropped, said once.
  const closed = [...dated.map(({ mail, at: start }) => ({ mail, end: start + DATED_LATE_MS })), { mail: "open" as const, end: openUntil }]
    .find(({ end }) => at >= end && at < end + HOUR_MS)?.mail ?? null;
  if (due === null && closed === null) return 0;

  const store = leadStore();
  const read = await store.deadlineAudience();
  if (!read.ok) throw new Error("leads unreadable: deadline");
  if (closed !== null && !read.leads.some((lead) => lead.deadline_mails[closed] !== undefined)) log({ mail: closed, outcome: "dropped", reason: "window passed" });
  if (due === null) return 0;

  const opened = openedAt(read.leads);
  if (due === "open" && opened !== null && at >= opened + DAY_MS) return 0;

  const testDomains = new Set(read.testDomains);
  const byAddress = new Map<string, DeadlineLead[]>();
  for (const lead of read.leads) {
    const address = lead.email.toLowerCase();
    byAddress.set(address, [...(byAddress.get(address) ?? []), lead]);
  }

  let sent = 0;
  for (const [address, leads] of byAddress) {
    if (isOwnerEmail(address) || leads.some((lead) => lead.converted_at !== null || lead.deadline_mails[due] !== undefined)) continue;
    const missed = today === undefined ? undefined : leads.find((lead) => lead.deadline_mails[missedMark(due)] !== undefined);
    if (retry !== (missed !== undefined)) continue;
    // The retry keeps the first try's limits: a lead past its notes is sent nothing.
    const lead = target(missed === undefined ? leads : [missed], testDomains, due);
    if (lead === null) continue;
    // One selling mail a day: a lead mailed in the last 24 hours waits, inside the window, or misses this one.
    if (Math.max(...leads.map(lastSellingAt)) > at - DAY_MS) continue;
    const taken = await store.isRemoved(lead.domain);
    if (!taken.ok) throw new Error("removals unreadable: deadline");
    if (taken.removed) continue;
    const account = await accountStore().accountByEmail(address);
    if (!account.ok || account.account !== null) continue;

    // Only the opening day draws the page, from the lead's own row; a failed read draws no frame.
    const row = due === "open" ? await store.readLead(lead.id) : null;
    const read = row?.ok === true && row.lead !== null ? await notePageOf(row.lead) : null;
    const page = read === "unread" ? null : read;
    const letter = buildDeadline({ email: lead.email, domain: lead.domain, mail: due, at: now, page });
    const mark = now.toISOString();
    const result = await sendOnce({
      kind: "nurture",
      subjectId: lead.id,
      claim: async () => {
        const claim = await store.claimDeadlineMail(lead, due, mark);
        return claim.ok && claim.claimed;
      },
      // The event names the address and the mail, so the vendor's key turns a second run's send into the same mail.
      send: () => sendEmail({ kind: "nurture", to: lead.email, event: `deadline/${due}`, ...letter }),
      // A dated mail's failed first try owes one more today; a failed retry owes none.
      release: async () => {
        const rest = Object.fromEntries(Object.entries(lead.deadline_mails).filter(([mail]) => mail !== missedMark(due)));
        const after = retry || today === undefined ? rest : { ...rest, [missedMark(due)]: mark };
        if (!(await store.releaseDeadlineMail({ ...lead, deadline_mails: after }, due, mark)).ok) throw new Error("the lead store refused the release");
      },
    });
    if (!result.sent) {
      log({ leadId: lead.id, mail: due, outcome: "not-sent", reason: result.reason });
      continue;
    }

    const count = lead.touch_count + 1;
    const running = lead.sequence_state === "running" && lead.sequence_started_at !== null;
    const next = running && count < NURTURE_MAX_TOUCHES
      ? Math.max(hoursAfter(new Date(lead.sequence_started_at as string), NURTURE_H[count] as number).getTime(), at + DAY_MS)
      : null;
    const counted = await store.patchLead(lead.id, {
      touch_count: count,
      // This mail is one of the three notes: a running sequence moves its next touch a day on, or finishes.
      ...(running ? { sequence_state: next === null ? "finished" : "running", next_touch_at: next === null ? null : new Date(next).toISOString() } : {}),
    });
    sent += 1;
    // Sent and marked, but not counted as one of the three notes, so it is said.
    log({ leadId: lead.id, mail: due, outcome: counted.ok ? "sent" : "sent-uncounted", touch: count });
  }
  return sent;
}
