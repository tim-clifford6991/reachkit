// The free first page's mails after its three notes: at most one a week, each about something stored with the page that no mail
// has told yet, and none once all of it is told. The mark is claimed before the send, so nothing goes twice.
import { finishedPage } from "@/lib/free-page/store";
import { buildFlowWeek, weekTopics, type WeekTopic } from "../templates/first-page/flow";
import { sendOnce } from "../once";
import { sendEmail, type SendResult } from "../send";
import { inAWeek, toldMark } from "./deadline";
import { leadStore, type LeadPatch, type LeadRow } from "./store";

const markOf = (topic: WeekTopic): string => `week${topic}`;

/** `told`: what went and is counted. `rest`: all is told, with what the row then holds. `failed`: still owed. */
export type WeeklyOutcome = { did: "told"; patch: LeadPatch } | { did: "rest"; patch: LeadPatch } | { did: "taken" } | { did: "failed"; reason: string };

/** Sends this week's mail, if there is one; `paceAllows` was asked first. */
export async function sendWeekly(lead: LeadRow, now: Date): Promise<WeeklyOutcome> {
  const topics = weekTopics(await finishedPage(lead.scan_id));
  const due = topics.find(({ topic }) => [markOf(topic), toldMark(topic)].every((mark) => lead.deadline_mails[mark] === undefined));
  if (due === undefined) return { did: "rest", patch: { sequence_state: "finished", next_touch_at: null } };

  const store = leadStore(), mark = markOf(due.topic), at = now.toISOString();
  const result: SendResult | { sent: false; reason: "taken" } = await sendOnce({
    kind: "nurture",
    subjectId: lead.id,
    claim: async () => {
      const claim = await store.claimDeadlineMail(lead, mark, at);
      return claim.ok && claim.claimed;
    },
    send: () => sendEmail({ kind: "nurture", to: lead.email, event: `${lead.id}/${mark}`, ...buildFlowWeek(lead, due, now) }),
    release: async () => {
      if (!(await store.releaseDeadlineMail(lead, mark, at)).ok) throw new Error("the lead store refused the release");
    },
  });
  if (result.sent) return { did: "told", patch: { touch_count: lead.touch_count + 1, next_touch_at: inAWeek(now) } };
  return result.reason === "taken" ? { did: "taken" } : { did: "failed", reason: result.reason };
}
