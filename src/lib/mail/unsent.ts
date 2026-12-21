// SPEC §8 *Sent, or stores why*: every failed try of a mail is one `ops_events` row naming the mail and its reason. At
// `MAIL_MAX_TRIES` rows the mail stops and the owner's digest gets one line. Rows hold ids and reasons, never an address.
import { MAIL_MAX_TRIES } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import type { LeftInWordPress } from "@/lib/account/lifecycle/left-in-wordpress";

const TRY = "mail_try";
const OWED = "mail_owed";
/** The reader's own opt-out: no later try changes it, and it is no fault to tell the owner. */
const OPTED_OUT = "suppressed";

/** The tries stored for `mail`, each its reason. A read that fails throws, so an uncounted mail is not sent. */
async function reasonsOf(mail: string): Promise<string[]> {
  const { data, error } = await dbAdmin().from("ops_events").select("code").eq("kind", TRY).eq("read", mail);
  if (error !== null) throw new Error(`mail tries: ${error.message}`);
  return data.map((row) => row.code);
}

const isStopped = (reasons: readonly string[]) => reasons.length >= MAIL_MAX_TRIES || reasons.includes(OPTED_OUT);

/** Whether `mail`, keyed `{name}/{subject id}/{occasion}`, has used its tries. */
export async function mailStopped(mail: string): Promise<boolean> {
  return isStopped(await reasonsOf(mail));
}

/** Stores why one try of `mail` did not go; true once the mail has stopped. Never throws: the caller's work outlives its mail. */
export async function noteUnsent(mail: string, reason: string): Promise<boolean> {
  try {
    const { error } = await dbAdmin().from("ops_events").insert({ kind: TRY, read: mail, code: reason.slice(0, 40) });
    if (error !== null) throw new Error(error.message);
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
  readonly leftInWordPress: LeftInWordPress;
  readonly erasedBy: string;
}

/** A mail whose own moment has passed, which the maintenance tick sends again. */
type OwedMail =
  | { readonly mail: "report" | "setup-done" | "connected" | "broken-destination"; readonly id: string }
  | { readonly mail: "goodbye"; readonly id: string; readonly facts: GoodbyeFacts };

/** Counts a failed first try and keeps the mail for the tick; `siteId` lets the account's purge take the row. */
export async function oweMail(owed: OwedMail, reason: string, siteId: string | null = null): Promise<void> {
  if (await noteUnsent(`${owed.mail}/${owed.id}`, reason)) return;
  const { error } = await dbAdmin().from("ops_events").insert({ kind: OWED, read: JSON.stringify(owed), code: owed.id.slice(0, 40), site_id: siteId });
  if (error !== null) console.error(JSON.stringify({ event: "mail_owed_unwritten", mail: owed.mail, id: owed.id, detail: error.message }));
}

export async function owedMails(): Promise<readonly string[]> {
  const { data, error } = await dbAdmin().from("ops_events").select("read").eq("kind", OWED);
  if (error !== null) throw new Error(`owed mails: ${error.message}`);
  // Two triggers may each have kept the same mail: it is one mail, tried once a tick.
  return [...new Set(data.map((row) => row.read))];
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
  const { error } = await dbAdmin().from("ops_events").delete().eq("kind", OWED).eq("read", read);
  if (error !== null) throw new Error(`owed mails: ${error.message}`);
  // The connected mail waits for this one, and its own trigger may have passed.
  if (owed.mail === "setup-done" && reason !== "taken") await (await import("./onboarding")).sendOnboardingMails(owed.id);
  return { done: true };
}
