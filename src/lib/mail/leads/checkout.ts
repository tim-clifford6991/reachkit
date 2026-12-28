// The checkout-not-finished mail: one per unpaid checkout of a report with one lead, on the first hourly tick an hour after it was opened. It is outside
// the three notes and their one-a-day pace, so it moves no note. The mark on the lead is claimed before the send, so a re-run sends nothing twice.
import { accountStore } from "@/lib/account/store";
import { CHECKOUT_MAIL_AFTER_H } from "@/lib/config/constants";
import { finishedPage } from "@/lib/free-page/store";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { buildCheckout } from "../templates/nurture/checkout";
import { ownHref } from "../templates/first-page/flow";
import { sendOnce } from "../once";
import { sendEmail } from "../send";
import { noteUnsent } from "../unsent";
import { hoursAfter } from "./clock";
import { isOver, isPaused } from "./passed";
import { noteFacts, openedCheckouts } from "./report";
import { leadStore, type LeadRow } from "./store";

const MARK = "checkout";

/** Whether a key of `deadline_mails` marks this mail, which is no note. */
export const isCheckoutMark = (mail: string): boolean => mail.startsWith(MARK);

/** When this lead was last told of an unfinished checkout; 0 where never. */
const toldAt = (lead: Pick<LeadRow, "deadline_mails">): number =>
  Math.max(0, ...Object.entries(lead.deadline_mails).flatMap(([mail, at]) => (isCheckoutMark(mail) ? [Date.parse(at)] : [])));

/** Sends the mail to every lead owed it; returns how many went. */
export async function sendCheckoutMails(now: Date): Promise<number> {
  const latest = hoursAfter(now, -CHECKOUT_MAIL_AFTER_H).getTime();
  // Older than a day of tries is too late to answer.
  const opened = await openedCheckouts(now);
  if (opened === null) throw new Error("checkouts unreadable");
  const due = new Map<string, number>();
  for (const [scanId, openings] of opened) {
    const opening = Math.max(...openings.filter((opened) => opened <= latest && opened > latest - DAY_MS));
    if (Number.isFinite(opening)) due.set(scanId, opening);
  }
  if (due.size === 0) return 0;

  const store = leadStore();
  const read = await store.leadsOfScans([...due.keys()]);
  if (!read.ok) throw new Error("leads unreadable: checkout");

  let sent = 0;
  for (const lead of read.leads) {
    const opening = due.get(lead.scan_id);
    // A checkout names its report and no person, so with two leads it cannot be told whose it was.
    if (opening === undefined || read.leads.some((other) => other.id !== lead.id && other.scan_id === lead.scan_id)) continue;
    if (isPaused(lead) || (await isOver(lead)) !== false) continue;
    const address = await store.leadsForAddress(lead.email);
    if (!address.ok || address.leads.some((each) => each.converted_at !== null)) continue;
    // At most one of these a day per address, and a checkout opened within that day is not told later.
    if (opening <= Math.max(...address.leads.map(toldAt)) + DAY_MS) continue;
    const account = await accountStore().accountByEmail(lead.email);
    if (!account.ok || account.account !== null) continue;

    const search = lead.flow ? await finishedPage(lead.scan_id).then((page) => page?.question ?? null, () => null) : ((await noteFacts(lead)).page?.search ?? null);
    const letter = buildCheckout({ email: lead.email, domain: lead.domain, at: now, search, ...(lead.flow ? { href: ownHref(lead.id, "#offer") } : {}) });
    const mark = `${MARK}${opening}`;
    const markedAt = now.toISOString();
    const claim = async () => {
      const claimed = await store.claimDeadlineMail(lead, mark, markedAt);
      return claimed.ok && claimed.claimed;
    };
    const result = await sendOnce({
      kind: "nurture",
      subjectId: lead.id,
      claim,
      send: () => sendEmail({ kind: "nurture", to: lead.email, event: `${lead.id}/${mark}`, ...letter }),
      release: async () => {
        if (!(await store.releaseDeadlineMail(lead, mark, markedAt)).ok) throw new Error("the lead store refused the release");
      },
    });
    if (result.sent) sent += 1;
    // A mail that has used its tries keeps its mark, so it is not tried again.
    else if (result.reason !== "taken" && (await noteUnsent(`checkout/${lead.id}/${opening}`, result.reason))) await claim();
    console.log(JSON.stringify({ event: "checkout_mail", leadId: lead.id, outcome: result.sent ? "sent" : "not-sent", ...(result.sent ? {} : { reason: result.reason }) }));
  }
  return sent;
}
