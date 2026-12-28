// SPEC §8 *Sent, or stores why*: every failed try of a mail is one `ops_events` row naming the mail and its reason. A mail
// stops at its first failed try `MAIL_TRY_DAYS` after its first, and the owner's digest gets one line. Rows hold ids and reasons, never an address.
import { MAIL_EAGER_TRIES, MAIL_TRY_DAYS } from "@/lib/config/constants";
import { dropOpsEvents, opsEvents, writeOpsEvents, type OpsEvent } from "@/lib/ops/events";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** The reader's own opt-out: no later try changes it, and it is no fault to tell the owner. */
const OPTED_OUT = "suppressed";
// An hourly try, with room for a tick that starts a few minutes late.
const REST_MS = 50 * 60_000;

/** The tries stored for `mail`. A read that fails throws, so an uncounted mail is not sent. */
const triesOf = (mail: string) => opsEvents("mail_try", { read: mail });

function standing(tries: readonly OpsEvent<"mail_try">[], now: Date): "stopped" | "rests" | null {
  if (tries.length === 0) return null;
  const at = tries.map((row) => Date.parse(row.at));
  const last = Math.max(...at);
  if (tries.some((row) => row.code === OPTED_OUT) || last - Math.min(...at) >= MAIL_TRY_DAYS * DAY_MS) return "stopped";
  return tries.length >= MAIL_EAGER_TRIES && now.getTime() - last < REST_MS ? "rests" : null;
}

/** Why `mail`, keyed `{name}/{subject id}/{occasion}`, is not tried now: it has stopped, or it rests until its hourly try. */
export async function mailWaits(mail: string): Promise<"stopped" | "rests" | null> {
  return standing(await triesOf(mail), new Date());
}

/** Stores why one try of `mail` did not go; true once the mail has stopped. Never throws: the caller's work outlives its mail. */
export async function noteUnsent(mail: string, reason: string): Promise<boolean> {
  try {
    // The try's own time, so the window is measured on the clock that decides it.
    const now = new Date();
    await writeOpsEvents("mail_try", { read: mail, code: reason.slice(0, 40), at: now.toISOString() });
    if (standing(await triesOf(mail), now) !== "stopped") return false;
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
  /** The hosted address whose DNS record the customer can now delete; absent where there was none. */
  readonly host?: string;
  /** The website's free report stays public; absent where there is none. */
  readonly freeReport?: true;
}

/** A mail whose own moment has passed, which the maintenance tick sends again. */
export type OwedMail =
  | { readonly mail: "report" | "setup-done" | "connected" | "broken-destination"; readonly id: string }
  | { readonly mail: "goodbye"; readonly id: string; readonly facts: GoodbyeFacts };

/** Counts a failed first try and keeps the mail for the tick; `siteId` lets the account's purge take the row. */
export async function oweMail(owed: OwedMail, reason: string, siteId: string | null = null): Promise<void> {
  if (!(await noteUnsent(`${owed.mail}/${owed.id}`, reason))) await holdMail(owed, siteId, new Date());
}

/** Keeps a mail for the tick with no try counted. */
export async function holdMail(owed: OwedMail, siteId: string | null, now: Date): Promise<void> {
  await writeOpsEvents("mail_owed", { read: owed, code: owed.id.slice(0, 40), siteId, at: now.toISOString() })
    .catch((error: unknown) => console.error(JSON.stringify({ event: "mail_owed_unwritten", mail: owed.mail, id: owed.id, detail: String(error) })));
}

/** When the mail was first kept, or `null` where it is not. */
export async function owedSince(owed: OwedMail): Promise<Date | null> {
  const [first] = await opsEvents("mail_owed", { read: owed }, { limit: 1 });
  return first === undefined ? null : new Date(first.at);
}

export async function owedMails(): Promise<readonly string[]> {
  // Two triggers may each have kept the same mail: it is one mail, tried once a tick.
  return [...new Set((await opsEvents("mail_owed", {})).map((row) => JSON.stringify(row.read)))];
}

/** `null` once sent or no longer due, `taken` while another run holds it, `waits` while another mail is to bring its news, otherwise why it did not go. */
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
  if ((await mailWaits(`${owed.mail}/${owed.id}`)) === "rests") return { done: true };
  const reason = await tryOwed(owed);
  if (reason === "waits") return { done: true };
  if (reason !== null && reason !== "taken" && !(await noteUnsent(`${owed.mail}/${owed.id}`, reason))) return { degraded: `${owed.mail}:${reason}` };
  await dropOpsEvents("mail_owed", owed);
  // The connected mail waits for this one, and its own trigger may have passed.
  if (owed.mail === "setup-done" && reason !== "taken") await (await import("./onboarding")).sendOnboardingMails(owed.id);
  return { done: true };
}
