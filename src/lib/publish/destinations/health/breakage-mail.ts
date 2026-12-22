// BUILD §9 — one `account` mail per breakage, only to a customer who has not come back on their own: pages are held, how
// many, and reconnecting releases them. No further mail until it is reconnected and breaks again. Five conjuncts:
//   health <> 'ok'                     it is actually broken
//   it once worked                     never connected is the setup reminders' to chase, not a breakage
//   now - health_changed_at >= 24 h    and has been, for long enough
//   broken_mail_sent_at is null        and we have not written yet
//   lastSignInAt < health_changed_at   and they have not seen it on a screen since
// The guard is data: stamped on hand-off, cleared by `writeHealth` back at `ok`. It rides `draft/generate`'s daily loop,
// since no read path sees a customer who stays away; a failed one is retried by the maintenance tick (SPEC §8).
import { PAGES_LANDING_PATH } from "@/lib/account/identity/addresses";
import { DESTINATION_BREAKAGE_MAIL_DELAY_H, MAILED_LINK_REUSE_MIN } from "@/lib/config/constants";
import { sendEmail } from "@/lib/mail/send";
import { buildDestinationBroken } from "@/lib/mail/templates/account";
import { mailStopped, oweMail } from "@/lib/mail/unsent";
import { publishDb } from "../../db";
import { heldPages } from "../../switch";
import { liveDestinations, markBreakageMailSent, type DestinationRecord } from "../store";

const HOUR_MS = 3_600_000;

/** The occasion and payload: a copy key and a count, never a sentence or anything a vendor said. */
export type BreakageMail =
  | { due: false }
  | {
      due: true;
      destinationId: string;
      held: number;
      to: string;
      copy: "mail.account.destinationBroken.subject";
    };

type SiteOwner = { user_id: string; domain: string | null };
type OwnerRow = { email: string; first_signed_in_at: string | null };

/** The customer's last sign-in, from Supabase Auth, with `users.first_signed_in_at` as the floor if that cannot be
 *  read. The last, not the first, since the rule is "has not signed in since it broke". */
async function ownerOf(siteId: string): Promise<{ userId: string; email: string; domain: string; lastSignInAt: Date | null } | null> {
  const site = await publishDb()
    .from<SiteOwner>("sites")
    .select("user_id, domain")
    .eq("id", siteId)
    .single();
  if (site.error !== null || site.data === null) return null;

  const owner = await publishDb()
    .from<OwnerRow>("users")
    .select("email, first_signed_in_at")
    .eq("id", site.data.user_id)
    .single();
  if (owner.error !== null || owner.data === null) return null;

  const firstStamp = owner.data.first_signed_in_at;
  const first = firstStamp === null ? null : new Date(firstStamp);
  // Imported at the call, as only this reaches the auth admin client.
  const { identityAuth } = await import("@/lib/account/identity/auth");
  const latest = await identityAuth().lastSignInAt(site.data.user_id);
  return {
    userId: site.data.user_id,
    email: owner.data.email,
    domain: site.data.domain ?? "",
    lastSignInAt:
      first === null || (latest !== null && latest.getTime() > first.getTime()) ? latest ?? first : first,
  };
}

/** Whether the site has ever had a page delivered; an unreadable answer is no, so a doubt never mails. */
async function hasPublication(siteId: string): Promise<boolean> {
  const { data, error } = await publishDb()
    .from<{ id: string }>("publications")
    .select("id")
    .eq("site_id", siteId)
    .limit(1);
  return error === null && (data?.length ?? 0) > 0;
}

/** Read from the health columns, never `config`. No column records a past success, so a hosted host that is not live
 *  counts as having worked only once a page went out. */
async function neverConnected(row: DestinationRecord): Promise<boolean> {
  if (row.health_reason === "never_connected") return true;
  // Setup's insert before its first check: nothing has been read from the site yet.
  if (row.kind !== "hosted") return row.health_reason === null;
  return row.hostname_state !== "live" && !(await hasPublication(row.site_id));
}

type Occasion = Extract<BreakageMail, { due: true }> & { userId: string; host: string };

/** The site's destination that has been broken for long enough and not written about. */
async function brokenRow(siteId: string, now: Date): Promise<DestinationRecord | null> {
  const row = (await liveDestinations(siteId)).find((one) => one.health !== "ok" && one.broken_mail_sent_at === null);
  // An unreadable date compares false, so it is not due.
  return row !== undefined && now.getTime() - Date.parse(row.health_changed_at) >= DESTINATION_BREAKAGE_MAIL_DELAY_H * HOUR_MS ? row : null;
}

async function occasionFor(broken: DestinationRecord): Promise<Occasion | null> {
  if (await neverConnected(broken)) return null;
  const owner = await ownerOf(broken.site_id);
  if (owner === null) return null;
  // Never signed in at all is the strongest form of "not since it broke".
  if (owner.lastSignInAt !== null && owner.lastSignInAt.getTime() >= Date.parse(broken.health_changed_at)) return null;

  const held = await heldPages(broken.site_id);
  return {
    due: true,
    destinationId: broken.id,
    held: held.count,
    to: owner.email,
    copy: "mail.account.destinationBroken.subject",
    userId: owner.userId,
    // The host visitors cannot open: the hosted one, else the site's own address.
    host: broken.hostname ?? owner.domain,
  };
}

/** Whether one breakage mail is due now: the occasion, never a sentence or a send. */
export async function breakageMailDue(siteId: string, now: Date): Promise<BreakageMail> {
  const broken = await brokenRow(siteId, now);
  const occasion = broken === null ? null : await occasionFor(broken);
  if (occasion === null) return { due: false };
  const { destinationId, held, to, copy } = occasion;
  return { due: true, destinationId, held, to, copy };
}

/** The mail's one action: a sign-in link onto Settings › Pages and its Reconnect control (§4.7). Imported at the call,
 *  as identity pulls Supabase Auth. */
async function pagesLink(a: { userId: string; to: string }): Promise<string | null> {
  const { signInLinkTo } = await import("@/lib/account/identity/links");
  return signInLinkTo({ ...a, landsOn: PAGES_LANDING_PATH, reuseMin: MAILED_LINK_REUSE_MIN });
}

/** What the send did. `tried` names the breakage, `{site}/{when it broke}`, where the mail was due and did not go. */
export type BreakageMailOutcome =
  | { sent: true; destinationId: string; held: number }
  | { sent: false; reason: string; tried?: string };

/** One try: the guard is stamped after the send, never before. */
async function tryBreakageMail(siteId: string, now: Date): Promise<BreakageMailOutcome> {
  const broken = await brokenRow(siteId, now);
  if (broken === null) return { sent: false, reason: "not-due" };
  const tried = `${siteId}/${broken.health_changed_at}`;
  try {
    if (await mailStopped(`broken-destination/${tried}`)) return { sent: false, reason: "stopped" };
    const due = await occasionFor(broken);
    if (due === null) return { sent: false, reason: "not-due" };
    const href = await pagesLink({ userId: due.userId, to: due.to });
    if (href === null) return { sent: false, reason: "no-link", tried };
    const mail = buildDestinationBroken({ held: due.held, href, at: now, host: due.host });
    const result = await sendEmail({ kind: "account", to: due.to, event: `breakage/${broken.id}/${broken.health_changed_at}`, ...mail });
    if (!result.sent) return { sent: false, reason: result.reason, tried };
    await markBreakageMailSent(broken.id, now);
    return { sent: true, destinationId: broken.id, held: due.held };
  } catch {
    return { sent: false, reason: "store", tried };
  }
}

/** Sends the mail if due; one that fails is left to the maintenance tick, so the daily loop never loses its work to a mail. */
export async function sendBreakageMail(siteId: string, now: Date): Promise<BreakageMailOutcome> {
  const outcome = await tryBreakageMail(siteId, now);
  if (!outcome.sent && outcome.tried !== undefined) await oweMail({ mail: "broken-destination", id: outcome.tried }, outcome.reason, siteId);
  return outcome;
}

/** The tick's try of an owed one: `null` once sent, no longer due or stopped, otherwise why it did not go. */
export async function retryBreakageMail(tried: string): Promise<string | null> {
  const outcome = await tryBreakageMail(tried.split("/")[0]!, new Date());
  return outcome.sent || outcome.tried === undefined ? null : outcome.reason;
}
