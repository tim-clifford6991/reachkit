// The owner's operations mail: no error-tracking vendor, so this seam tells `OWNER_EMAILS`. Only a page that failed to publish,
// a payment or sign-in path that is down, an address not secure after a day, a price about to end on pages not ready for it, a refused spend, and money or vendor credit that needs a person are sent at once; every other occasion is an `ops_events` row that
// one daily digest lists. Nothing here throws: a report about a failure must not become a second one. Every arm ends in one log line.
import { DIGEST_HOUR_UTC } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { opsEvents, writeOpsEvents } from "@/lib/ops/events";
import { addDays, DAY_MS } from "@/lib/scan/weekly/week";
import { sendEmail } from "../send";
import { buildIncidentAlert, buildLinesNow, buildOwnerDigest, countedAbove, type DigestLine, type MarketWeek, type OpsAlertMail, type OpsIncident } from "../templates/ops";

function log(occasion: string, outcome: string): void {
  console.warn(JSON.stringify({ event: "ops_incident_alert", occasion, outcome }));
}

/** An error's class name, never its message. */
export function errorNameOf(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/** One owner mail per (job, error class, day); `job_error_mails`'s primary key decides it. */
export interface ErrorMailKey {
  readonly jobId: string;
  readonly errorName: string;
  /** The calendar day the caller counts in, `YYYY-MM-DD`. */
  readonly day: string;
}

// The client, not the query: a query is thenable, and an async function returning one would run it.
async function claims() {
  const { dbAdmin } = await import("@/lib/db");
  return dbAdmin();
}

/** True when this caller inserted the key, the one that sends. Throws when the table cannot answer. */
export async function claimOwnerMail(key: ErrorMailKey, at: Date): Promise<boolean> {
  // `ignoreDuplicates` is `insert … on conflict do nothing returning`: only the inserting caller gets a row back.
  const { data, error } = await (await claims()).from("job_error_mails")
    .upsert(
      { job_id: key.jobId, error_name: key.errorName, day: key.day, mailed_at: at.toISOString() },
      { onConflict: "job_id,error_name,day", ignoreDuplicates: true }
    )
    .select("job_id");
  if (error !== null) throw new Error(error.message);
  return (data ?? []).length === 1;
}

/** Deletes the claim, so a mail that was not sent does not use up the day. */
export async function releaseOwnerMail(key: ErrorMailKey): Promise<void> {
  const { error } = await (await claims()).from("job_error_mails")
    .delete()
    .eq("job_id", key.jobId)
    .eq("error_name", key.errorName)
    .eq("day", key.day);
  if (error !== null) throw new Error(error.message);
}

/** Sends one mail to every owner address, each result logged; true when at least one was accepted. */
export async function mailOwners(mail: OpsAlertMail, event: string, logOutcome: (outcome: string) => void): Promise<boolean> {
  let owners: readonly string[];
  try {
    owners = env.OWNER_EMAILS;
  } catch {
    logOutcome("no-owners");
    return false;
  }
  let accepted = false;
  for (const to of owners) {
    try {
      const result = await sendEmail({ kind: "ops", to, subject: mail.subject, subjectVars: mail.subjectVars, preheader: mail.preheader, preheaderVars: mail.preheaderVars, blocks: mail.blocks, event });
      logOutcome(result.sent ? "sent" : result.reason);
      if (result.sent) accepted = true;
    } catch {
      logOutcome("threw");
    }
  }
  return accepted;
}

const DIGEST = "owner-digest";
const today = () => new Date().toISOString().slice(0, 10);

/** The `day` of a claim that holds for ever. */
export const EVER = "1970-01-01";

/** Tells once per cause and `day`, by default the UTC day; true where this one went out and is recorded. One not told is given back. A claim the
 *  database could not answer still tells, under the one vendor key `tell` is handed: the vendor sends one mail a job and day, whatever the cause. */
export async function tellOnce(jobId: string, cause: string, tell: (event?: string) => Promise<boolean>, day = today()): Promise<boolean> {
  const key = { jobId, errorName: cause, day };
  try {
    const claimed = await claimOwnerMail(key, new Date()).catch(() => null);
    if (claimed === false) return false;
    if (claimed === null) return (await tell(`unclaimed/${jobId}/${today()}`), false);
    const told = await tell();
    if (!told) await releaseOwnerMail(key);
    return told;
  } catch {
    log(jobId, "threw");
    return false;
  }
}

type DigestRow = { readonly read: string; readonly code: string };

/** Rows in id order become one line per occasion, in the order each first appeared. */
function linesOf(rows: readonly DigestRow[]): DigestLine[] {
  const lines = new Map<string, { count: number; codes: Set<string> }>();
  for (const row of rows) {
    const line = lines.get(row.read) ?? { count: 0, codes: new Set<string>() };
    line.count += 1;
    line.codes.add(row.code);
    lines.set(row.read, line);
  }
  return [...lines].map(([occasion, line]) => ({ occasion, count: line.count, codes: [...line.codes] }));
}

/** A held competitor change by its page, competitor and reason: a code is too short for them, so its own event is read. */
async function named(rows: readonly DigestRow[]): Promise<DigestRow[]> {
  const codes = rows.filter((row) => row.read === "rival-change-held").map((row) => row.code);
  const events = codes.length === 0 ? null : held(await orUnread("competitor changes", () => opsEvents("rival_change_held", { code: codes }, { whole: true })));
  const said = new Map((events ?? []).flatMap(({ code, read }) => (read?.url === undefined || read.competitor === undefined ? [] : [[code, `${read.url} ${read.competitor} ${read.why}`] as const])));
  return rows.map((row) => (row.read === "rival-change-held" ? { read: row.read, code: said.get(row.code) ?? row.code } : row));
}

/** Stores an occasion for the next digest, one row per short code. Where no row can be written, those lines go now as a mail
 *  of their own, so nothing is dropped. True when stored or accepted. */
export async function tellOwner(occasion: string, codes: readonly string[], period = today(), event?: string): Promise<boolean> {
  const rows = (codes.length > 0 ? codes : ["-"]).map((code) => ({ read: occasion, code: code.slice(0, 40) }));
  try {
    await writeOpsEvents(DIGEST, rows);
    log(occasion, "stored");
    return true;
  } catch {
    // Told at once below.
  }
  return mailOwners(buildLinesNow(linesOf(rows)), event ?? `${period}/${occasion}/${rows.map((row) => row.code).join(",")}`, (outcome) => log(occasion, outcome));
}

/** Where each incident goes: a mail told at once, or the digest rows' short codes. A new occasion without a route fails typecheck. */
type Route = { [K in OpsIncident["occasion"]]: (incident: Extract<OpsIncident, { occasion: K }>) => OpsAlertMail | readonly string[] };

/** A failing job is told at once when it is publishing, or when the database it claims in is not answering. */
const job = (i: Extract<OpsIncident, { occasion: "job-failed" | "dead-lettered" }>) =>
  i.down === true || i.jobId.startsWith("publish/") ? buildIncidentAlert(i) : [`${i.jobId} ${i.errorName}`];

const ROUTE: Route = {
  "job-failed": job,
  "dead-lettered": job,
  "boot-refused": buildIncidentAlert,
  "sign-in-unsent": buildIncidentAlert,
  "payment-unprovisioned": buildIncidentAlert,
  "no-draft-at-publish": buildIncidentAlert,
  "no-first-page": buildIncidentAlert,
  "autopilot-stalled": buildIncidentAlert,
  "address-securing": buildIncidentAlert,
  "price-ending": buildIncidentAlert,
  "payment-dispute": buildIncidentAlert,
  "refund-by-hand": buildIncidentAlert,
  "name-renewal": buildIncidentAlert,
  "name-order": buildIncidentAlert,
  "vendor-credit": buildIncidentAlert,
  "market-too-small": (i) => [i.tier],
  "job-stale": (i) => i.jobId.startsWith("publish/") || i.jobId.startsWith("account/") ? buildIncidentAlert(i) : [i.jobId],
  "serp-unreadable": (i) => [i.cause],
  "vendor-low": (i) => [`$${(i.balanceCents / 100).toFixed(2)}${i.daysLeft === null ? "" : `, ${Math.floor(i.daysLeft)} days`}`],
  "mail-stopped": (i) => i.domains.map((domain) => `${domain} ${i.cause}`),
  "mail-unsent": (i) => [`${i.draftId.slice(0, 8)} ${i.reason}`],
  "step-retried": (i) => [`${i.step} attempt ${i.attempt} ${i.cents}¢`],
  "weekly-failed": (i) => [`${i.weekStart} ${i.reason} → next pass`],
  hot: (i) => [i.because === null ? `${i.stories ?? "?"} stories, ${i.events} events, ${i.offered.length} offered: ${i.offered.join("; ")}` : `none, because ${i.because}`],
};

/** Whether the occasion was told at once or stored, for a caller that stamps its own once-ness. `event` is the whole vendor key, over `period`. */
export async function reportIncident(incident: OpsIncident, period?: string, event?: string): Promise<boolean> {
  const routed = (ROUTE[incident.occasion] as (i: OpsIncident) => OpsAlertMail | readonly string[])(incident);
  if (Array.isArray(routed)) return tellOwner(incident.occasion, routed, period, event);
  const mail = routed as OpsAlertMail;
  return mailOwners(mail, event ?? `${period ?? today()}/${JSON.stringify(incident)}`, (outcome) => log(incident.occasion, outcome));
}

/** One page of rows per digest: a larger backlog is the next day's. */
const ROWS_PER_DIGEST = 500;

/** The UTC day whose digest may be due, from its hour on. */
export function ownerDigestDue(now: Date): readonly string[] {
  return now.getUTCHours() >= DIGEST_HOUR_UTC ? [now.toISOString().slice(0, 10)] : [];
}

/** The week's section where one is due, and the stamp that settles it once the digest is accepted. */
export type WeekSection = { readonly week: MarketWeek | null; settle(): Promise<void> } | null;

/** What was read, or `"unread"`: one read that fails never holds the mail back. */
async function orUnread<T>(what: string, read: () => Promise<T>): Promise<T | "unread"> {
  try {
    return await read();
  } catch (error) {
    log(DIGEST, `${what} unread: ${errorNameOf(error)}`);
    return "unread";
  }
}

const held = <T>(value: T | "unread"): T | null => (value === "unread" ? null : value);

/** Sends the day's one digest, on a quiet day too: the figures of the day before, each founder's extra due, every stored row since
 *  the last digest, oldest first, and the week's section where one is due. What could not be read is said, and the next digest
 *  reads it again. The day's `job_error_mails` claim makes a second tick send nothing; a digest not accepted releases it. False when not accepted. */
export async function sendOwnerDigest(day: string, now: Date, weekSection: () => Promise<WeekSection>): Promise<boolean> {
  const key = { jobId: DIGEST, errorName: "daily", day };
  if (!(await claimOwnerMail(key, now))) return true;
  let accepted = false;
  try {
    const last = held(await orUnread("last digest", async () => (await opsEvents("owner-digest-sent", {}, { newest: true, limit: 1 }))[0] ?? { read: "0", code: new Date(now.getTime() - DAY_MS).toISOString() }));
    const { readDay } = await import("./day");
    const { founderDues } = await import("@/lib/account/offer/due");
    const stored = last === null ? null : held(await orUnread("events", () => opsEvents(DIGEST, { afterId: Number(last.read) }, { limit: ROWS_PER_DIGEST })));
    const due = last === null ? null : held(await orUnread("founders' extras", () => founderDues(new Date(last.code), now)));
    const section = await orUnread("week", weekSection);
    const figures = await readDay(addDays(day, -1)), above = countedAbove(figures), start = Date.parse(`${figures.day}T00:00:00.000Z`);
    // A row from before the figures' day, whose own digest never went out, is counted in no figure, so it is listed.
    const listed = stored?.filter((row) => !above.has(row.read) || Date.parse(row.at) < start) ?? null;
    const mail = buildOwnerDigest({ figures, lines: listed === null ? null : linesOf(await named(listed)), due, week: section === "unread" ? section : (section?.week ?? null) });
    accepted = await mailOwners(mail, `digest/${day}`, (outcome) => log(DIGEST, outcome));
    if (!accepted) return false;
    if (last !== null) await writeOpsEvents("owner-digest-sent", { read: String(stored?.at(-1)?.id ?? last.read), code: due === null ? last.code : now.toISOString() });
    if (section !== "unread") await section?.settle();
    return true;
  } finally {
    if (!accepted) await releaseOwnerMail(key).catch(() => undefined);
  }
}
