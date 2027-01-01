// BUILD §4.3 — three setup reminders at `SETUP_REMINDER_OFFSETS_H` (24, 72, 168 hours) to a founder
// who paid and is not live yet; no fourth. Owner R15: a stamped setup does not stop them; the first
// live page or a destination with `health = 'ok'` does. Checked at send time, never scheduled: the
// tick asks who is due now and each send re-reads the row, so going live at hour 71 stops hour 72.
// No working link, no send: the link is issued first, and a failure leaves the founder due at the
// next tick. `sites.setup_reminders_sent` is incremented after the send, or once a reminder has
// used its tries so the next offset still comes, and its check constraint refuses a fourth even on
// a double delivery.
import { CONNECT_LANDING_PATH, SETUP_LANDING_PATH } from "@/lib/account/identity/addresses";
import { MAILED_LINK_REUSE_MIN, SETUP_REMINDER_OFFSETS_H } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { addressSecuring } from "@/lib/publish/destinations/view";
import { sendEmail } from "../send";
import { buildSetupReminder, type ConnectPending } from "../templates/setup-reminder";
import { mailWaits, noteUnsent } from "../unsent";

const MS_PER_HOUR = 3_600_000;

/** A stamped site past its last offset by a day is not reminded, so one stamped before R15 is not mailed long after. */
const STAMPED_WINDOW_H = SETUP_REMINDER_OFFSETS_H.at(-1)! + SETUP_REMINDER_OFFSETS_H[0]!;

/** Why a send did nothing. Every arm is reported; none is a silent skip. */
export type ReminderOutcome =
  | { sent: true; index: number }
  | { sent: false; reason: "not-due" | "live" | "cancelled" | "no-link" | "mail" };

interface ReminderRow {
  id: string;
  created_at: string;
  setup_completed_at: string | null;
  setup_reminders_sent: number;
  user_id: string;
  /** Held by a business whose homepage we keep: we take its next step, so it is never reminded. */
  homepage?: unknown;
}

/** Which reminder is due, as an index into `SETUP_REMINDER_OFFSETS_H`, or `null`: the latest offset passed, so missed ones never go out in a row. Pure, and the whole schedule; more than three is refused here too. */
export function dueReminderIndex(a: {
  paidAt: Date;
  sent: number;
  now: Date;
}): number | null {
  const hours = (a.now.getTime() - a.paidAt.getTime()) / MS_PER_HOUR;
  const latest = SETUP_REMINDER_OFFSETS_H.filter((offset) => hours >= offset).length - 1;
  return latest >= a.sent ? latest : null;
}

const ROW_COLUMNS = "id, created_at, setup_completed_at, setup_reminders_sent, user_id, homepage:market->homepage";

/** Founders whose next reminder is due: the unfinished over the partial `idx_sites_setup_incomplete`, and the stamped inside
 *  their window and not live, filtered by `dueReminderIndex`. `created_at` stands in for the payment (§13). */
export async function sitesDueSetupReminder(now: Date = new Date()): Promise<readonly string[]> {
  const hoursAgo = (h: number) => new Date(now.getTime() - h * MS_PER_HOUR).toISOString();
  const [unstamped, stamped] = await Promise.all([
    everyRow(() => dbAdmin().from("sites").select(ROW_COLUMNS).is("setup_completed_at", null).lt("created_at", hoursAgo(SETUP_REMINDER_OFFSETS_H[0]!)).order("id")),
    everyRow(() => dbAdmin()
      .from("sites")
      .select(ROW_COLUMNS)
      .not("setup_completed_at", "is", null)
      .lt("setup_reminders_sent", SETUP_REMINDER_OFFSETS_H.length)
      .lt("created_at", hoursAgo(SETUP_REMINDER_OFFSETS_H[0]!))
      .gt("created_at", hoursAgo(STAMPED_WINDOW_H))
      .order("id")),
  ]);
  const error = unstamped.error ?? stamped.error;
  if (error) throw new Error(`sitesDueSetupReminder: ${error.message}`);

  const due = (row: ReminderRow) =>
    row.homepage == null &&
    dueReminderIndex({ paidAt: new Date(row.created_at), sent: row.setup_reminders_sent, now }) !== null;
  const stampedDue: string[] = [];
  for (const row of (stamped.data ?? []).filter(due)) {
    const standing = await standingOf(row);
    if (!standing.live && !standing.asked) stampedDue.push(row.id);
  }
  return [...(unstamped.data ?? []).filter(due).map((row) => row.id), ...stampedDue];
}

/** What a stamped site still lacks: live (a published page, a destination with `health = 'ok'`, or one whose record is right
 *  while we make its connection secure, so nothing waits on the customer), whether a page is
 *  written, the hosted address whose record is still missing, and whether a Monday mail has asked for that record. */
interface Standing {
  live: boolean;
  asked: boolean;
  written: boolean;
  waitingHost: string | null;
}

async function standingOf(row: ReminderRow): Promise<Standing> {
  const db = dbAdmin();
  const [published, destinations, written, mondays] = await Promise.all([
    db.from("publications").select("id").eq("site_id", row.id).not("published_at", "is", null).limit(1),
    db.from("destinations").select("kind, health, health_reason, hostname, hostname_state").eq("site_id", row.id).is("deleted_at", null),
    db.from("drafts").select("id").eq("site_id", row.id).not("body_md", "is", null).limit(1),
    db.from("scans").select("id").eq("site_id", row.id).not("digest_sent_at", "is", null).limit(1),
  ]);
  const error = published.error ?? destinations.error ?? written.error ?? mondays.error;
  if (error) throw new Error(`sendSetupReminder: could not read site ${row.id}: ${error.message}`);
  const held = destinations.data ?? [];
  // Once live, the record is not what is missing.
  const waitingHost = held.find((d) => d.kind === "hosted" && d.hostname_state !== "live")?.hostname ?? null;
  return {
    live: (published.data ?? []).length > 0 || held.some((d) => d.health === "ok" || addressSecuring(d.hostname_state, d.health_reason)),
    written: (written.data ?? []).length > 0,
    asked: waitingHost !== null && (mondays.data ?? []).length > 0,
    waitingHost,
  };
}

/** The record to carry, or `null` where the address holds none; a failed read leaves the mail without it. */
async function missingRecord(siteId: string, host: string | null): Promise<ConnectPending["record"]> {
  if (host === null) return null;
  // Lazy, as the sign-in link is: this module rides the maintenance job's static imports.
  const view = await import("../record").then(({ recordGuide }) => recordGuide({ siteId, host })).catch(() => null);
  return view === null ? null : { host, view };
}

async function readReminderRow(siteId: string): Promise<ReminderRow | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select(ROW_COLUMNS)
    .eq("id", siteId)
    .limit(1);
  if (error) throw new Error(`sendSetupReminder: could not read site ${siteId}: ${error.message}`);
  return data?.[0] ?? null;
}

/** `users.email`, or `"cancelled"` once the founder has cancelled or withdrawn: a reminder to connect is never sent after either. */
async function addressFor(userId: string): Promise<string | "cancelled" | null> {
  const { data, error } = await dbAdmin()
    .from("users")
    .select("email, cancelled_at, deleted_at")
    .eq("id", userId)
    .limit(1);
  if (error) throw new Error(`sendSetupReminder: could not read user ${userId}: ${error.message}`);
  const user = data?.[0];
  if (user?.cancelled_at || user?.deleted_at) return "cancelled";
  return user?.email ?? null;
}

/** Sends one founder's next reminder: due-ness, link, mail, then counter, so a failure at any step is one stored try. */
export async function sendSetupReminder(
  siteId: string,
  now: Date = new Date()
): Promise<ReminderOutcome> {
  const row = await readReminderRow(siteId);
  if (row === null || row.homepage != null) return { sent: false, reason: "not-due" };
  const index = dueReminderIndex({
    paidAt: new Date(row.created_at),
    sent: row.setup_reminders_sent,
    now,
  });
  if (index === null || (await mailWaits(`setup-reminder/${siteId}/${index}`)) === "rests") return { sent: false, reason: "not-due" };

  const standing = row.setup_completed_at === null ? null : await standingOf(row);
  if (standing?.live) return { sent: false, reason: "live" };
  if (standing?.asked) return { sent: false, reason: "not-due" };

  const to = await addressFor(row.user_id);
  if (to === "cancelled") return { sent: false, reason: "cancelled" };
  const past = async () => {
    const { error } = await dbAdmin().from("sites").update({ setup_reminders_sent: index + 1 }).eq("id", siteId);
    // Thrown, so the tick is retried; the mail's own key keeps a second send from leaving.
    if (error) throw new Error(`sendSetupReminder: could not count the reminder of ${siteId}: ${error.message}`);
  };
  const failed = async (reason: "no-link" | "mail", why: string): Promise<ReminderOutcome> => {
    if (await noteUnsent(`setup-reminder/${siteId}/${index}`, why)) await past();
    return { sent: false, reason };
  };
  if (to === null) return failed("no-link", "no-address");

  // No reminder before there is an account; no account means no link, no send, and the founder due again.
  let href: string | null = null;
  try {
    // Lazy: this module rides `src/jobs/account-maintenance.ts`'s static imports, and identity pulls Supabase Auth.
    const { signInLinkTo } = await import("@/lib/account/identity/links");
    href = await signInLinkTo({ userId: row.user_id, to, landsOn: standing === null ? SETUP_LANDING_PATH : CONNECT_LANDING_PATH, reuseMin: MAILED_LINK_REUSE_MIN });
  } catch {
    // No link, as below.
  }
  if (href === null) return failed("no-link", "no-link");

  const connect = standing === null ? undefined : { written: standing.written, record: await missingRecord(siteId, standing.waitingHost) };
  // A failed read is no place, so the mail offers no call it cannot keep.
  const held = await import("@/lib/account/offer/places").then(({ founderPlaceOf }) => founderPlaceOf(row.user_id, null)).catch(() => null);
  const pageFirst = await import("@/lib/free-page/live").then(({ pageGoesFirst }) => pageGoesFirst(siteId)).catch(() => false);
  const mail = buildSetupReminder({ signInHref: href, connect, at: now, place: held?.place != null, pageFirst });
  const result = await sendEmail({
    kind: "setup-reminder",
    to,
    event: `${siteId}/${index}`,
    subject: mail.subject,
    preheader: mail.preheader,
    blocks: mail.blocks,
    reason: mail.reason,
  });
  if (!result.sent) return failed("mail", result.reason);

  await past();
  return { sent: true, index };
}
