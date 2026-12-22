// SPEC §8 *Sent, or stores why*: every failed try of a mail is one `ops_events` row naming the mail and its reason. At
// `MAIL_MAX_TRIES` rows the mail stops and the owner's digest gets one line. Rows hold ids and reasons, never an address.
import { MAIL_MAX_TRIES } from "@/lib/config/constants";
import { dropOpsEvents, opsEvents, writeOpsEvents } from "@/lib/ops/events";

/** The reader's own opt-out: no later try changes it, and it is no fault to tell the owner. */
const OPTED_OUT = "suppressed";

/** The tries stored for `mail`, each its reason. A read that fails throws, so an uncounted mail is not sent. */
async function reasonsOf(mail: string): Promise<string[]> {
  return (await opsEvents("mail_try", { read: mail })).map((row) => row.code);
}

const isStopped = (reasons: readonly string[]) => reasons.length >= MAIL_MAX_TRIES || reasons.includes(OPTED_OUT);

/** Whether `mail`, keyed `{name}/{subject id}/{occasion}`, has used its tries. */
export async function mailStopped(mail: string): Promise<boolean> {
  return isStopped(await reasonsOf(mail));
}

/** Stores why one try of `mail` did not go; true once the mail has stopped. Never throws: the caller's work outlives its mail. */
export async function noteUnsent(mail: string, reason: string): Promise<boolean> {
  try {
    await writeOpsEvents("mail_try", { read: mail, code: reason.slice(0, 40) });
    if (!isStopped(await reasonsOf(mail))) return false;
    if (reason !== OPTED_OUT) {
      const [name, subject = ""] = mail.split("/");
      const { tellOwner } = await import("./ops/incident");
      await tellOwner("mail-unsent", [`${subject.slice(0, 8)} ${name}:${reason}`]);
    }
    return true;
  } catch (error) {
    console.error(JSON.stringify({ event: "mail_try_unwritten", mail, reason, detail: String(error) }));
    return false;
  }
}

/** What the Goodbye says that cannot be read again after the deletion. */
export interface GoodbyeFacts {
  readonly stillLive: number;
  readonly erasedBy: string;
}

/** A mail whose own moment has passed, which the maintenance tick sends again. */
export type OwedMail =
  | { readonly mail: "report" | "setup-done" | "connected" | "broken-destination"; readonly id: string }
  | { readonly mail: "goodbye"; readonly id: string; readonly facts: GoodbyeFacts };

/** Counts a failed first try and keeps the mail for the tick; `siteId` lets the account's purge take the row. */
export async function oweMail(owed: OwedMail, reason: string, siteId: string | null = null): Promise<void> {
  if (await noteUnsent(`${owed.mail}/${owed.id}`, reason)) return;
  await writeOpsEvents("mail_owed", { read: owed, code: owed.id.slice(0, 40), siteId })
    .catch((error: unknown) => console.error(JSON.stringify({ event: "mail_owed_unwritten", mail: owed.mail, id: owed.id, detail: String(error) })));
}

export async function owedMails(): Promise<readonly string[]> {
  // Two triggers may each have kept the same mail: it is one mail, tried once a tick.
  return [...new Set((await opsEvents("mail_owed", {})).map((row) => JSON.stringify(row.read)))];
}

/** `null` once sent or no longer due, `taken` while another run holds it, otherwise why it did not go. */
async function tryOwed(owed: OwedMail): Promise<string | null> {
  switch (owed.mail) {
    case "report":
      return (await import("./leads/report")).mailLeadReport(owed.id);
    case "goodbye":
      return (await import("@/lib/account/lifecycle/goodbye")).sendGoodbye(owed.id, owed.facts);
    case "broken-destination":
      return (await import("@/lib/publish/destinations/health")).retryBreakageMail(owed.id);
    default:
      return (await import("./onboarding")).tryOnboardingMail(owed.mail, owed.id);
  }
}

/** One more try of an owed mail; its row goes once the mail was sent or has stopped. */
export async function sendOwedMail(read: string): Promise<{ readonly done: true } | { readonly degraded: string }> {
  const owed = JSON.parse(read) as OwedMail;
  const reason = await tryOwed(owed);
  if (reason !== null && reason !== "taken" && !(await noteUnsent(`${owed.mail}/${owed.id}`, reason))) return { degraded: `${owed.mail}:${reason}` };
  await dropOpsEvents("mail_owed", owed);
  // The connected mail waits for this one, and its own trigger may have passed.
  if (owed.mail === "setup-done" && reason !== "taken") await (await import("./onboarding")).sendOnboardingMails(owed.id);
  return { done: true };
}
