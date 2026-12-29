// The owner's walk with one test customer: start it, move it to its next timed step, delete it.
// Time passes for it alone: its own stored dates move back and the app's real step then runs, on the app's real clock.
// Each function trusts its caller to have asked `isOwner` (`src/app/(account)/app/test-customer/actions.ts`).
import { addDays } from "date-fns";
import { ownerAlias } from "@/lib/account/owner";
import { FREE_PAGE, RETENTION_MAIL, SETUP_REMINDER_OFFSETS_H, TIMING } from "@/lib/config/constants";
import { dbAdmin, type Tables, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { heldForLastDay } from "@/lib/mail/leads/deadline";
import { opsEvents, writeOpsEvents } from "@/lib/ops/events";
import type { SubjectEvent } from "@/jobs/types";
import { pageRowFor, TIER } from "@/lib/free-page/store";
import { DAY_MS, localDay, nextDueAfter, siteZone, weekHasBegun, weekStartFor } from "@/lib/scan/weekly/week";
import { testValuesMissing, type TestValue } from "@/lib/account/stripe/client";
import type { TestPayment } from "./checkout";
import { newTestDomain } from "./mark";
import { runningTestDomain } from "./running";
import { movedTo } from "./stored";

/* eslint-disable local/no-select-star -- time passes for every date a row holds, so a moved row is read whole */

const PLAN_DAYS = 30;

/** What the next press does, in the order a customer meets them. */
export type TimedStep = "lead_page" | "lead_mail" | "open_account" | "setup_reminder" | "publish" | "live_check" | "monday" | "monday_mail" | "end_access" | "winback";
/** What the owner, or a job already running, does first. */
export type Waiting = "website" | "page" | "page_unstored" | "scan_stopped" | "payment" | "setup" | "first_scan" | "week" | "weekly_scan" | "finished";

export interface Walk {
  readonly domain: string;
  readonly address: string;
  readonly startedAt: Date;
  readonly signedInAt: Date | null;
  readonly waiting: Waiting | null;
  /** While its page or a scan is made, when Delete opens at the latest: a run still writing would put rows back. */
  readonly runsUntil: Date | null;
  /** When the week begins, while Monday's scan waits for it. */
  readonly weekBegins: Date | null;
  readonly next: { readonly step: TimedStep; readonly dueAt: Date } | null;
  /** Where its test payment stands, while that is what comes next. */
  readonly payment: TestPayment | null;
  /** Whether the free page's button opens the test checkout, `null` once the account is open. */
  readonly opensCheckout: boolean | null;
  /** The Stripe test values without which the account opens with no payment. */
  readonly missing: readonly TestValue[];
  readonly mails: readonly { readonly kind: string; readonly at: Date }[];
  readonly unstored: readonly { readonly step: string; readonly at: Date }[];
}

type Send = (jobId: "weekly/refresh", events: readonly SubjectEvent[]) => Promise<void>;

interface State {
  scan: Pick<Tables<"scans">, "id" | "domain" | "created_at">;
  lead: Pick<Tables<"leads">, "id" | "scan_id" | "first_page_state" | "sequence_state" | "next_touch_at"> | null;
  user: Pick<Tables<"users">, "id" | "first_signed_in_at" | "cancelled_at" | "winback_sent_at" | "paid_through"> | null;
  site: Pick<Tables<"sites">, "id" | "domain" | "timezone" | "created_at" | "setup_completed_at" | "setup_released_at" | "setup_stage" | "setup_reminders_sent"> | null;
}

const db = () => dbAdmin();

function rowsOf<T>(read: { data: T[] | null; error: { message: string } | null }): T[] {
  if (read.error !== null || read.data === null) throw new Error(`test customer: ${read.error?.message ?? "no answer"}`);
  return read.data;
}

/** The one test customer's rows, found by the row Start made, its oldest, which stands until Delete. */
async function current(): Promise<State | null> {
  const domain = await runningTestDomain();
  const scan = domain === null ? undefined : rowsOf(await db().from("scans").select("id, domain, created_at").eq("domain", domain).is("site_id", null).order("created_at").order("id").limit(1))[0];
  if (scan === undefined) return null;
  const [lead, site, user] = await Promise.all([
    db().from("leads").select("id, scan_id, first_page_state, sequence_state, next_touch_at").eq("domain", scan.domain).limit(1).then(rowsOf),
    db().from("sites").select("id, domain, timezone, created_at, setup_completed_at, setup_released_at, setup_stage, setup_reminders_sent").eq("domain", scan.domain).limit(1).then(rowsOf),
    db().from("users").select("id, first_signed_in_at, cancelled_at, winback_sent_at, paid_through").eq("email", ownerAlias(scan.domain)).limit(1).then(rowsOf),
  ]);
  return { scan, lead: lead[0] ?? null, site: site[0] ?? null, user: user[0] ?? null };
}

const at = (value: string | null | undefined): Date => new Date(value ?? Date.now());

type Standing = Pick<Walk, "next" | "waiting" | "runsUntil" | "weekBegins"> & { subject?: string };

/** The page and the scans that may still write, asked before anything else about the customer: neither an unfinished setup, an ended plan nor a deleted
 *  account stops one. `until` is when the last is dead at the latest, `null` with none. */
async function scansOf({ scan, lead, site }: State, now: Date) {
  /** `since`'s bound where it has not passed, else 0. */
  const alive = (since: string | null | undefined, boundS: number = TIMING.weeklyPassEndsWithinS): number => {
    const ends = since == null ? 0 : Date.parse(since) + boundS * 1000;
    return ends > now.getTime() ? ends : 0;
  };
  const page = lead?.first_page_state === "pending" ? alive((await pageRowFor({ id: lead.scan_id, domain: scan.domain }))?.record.startedAt, FREE_PAGE.claimStaleMinutes * 60) : 0;
  const passes = site === null ? [] : rowsOf(await db().from("scans").select("id, tier, status, digest_sent_at, created_at").eq("site_id", site.id).order("created_at", { ascending: false }));

  // The first scan starts in setup and goes on to the release; the release's own deadline can come first, and the stage then still stands.
  const deep = passes.find((pass) => pass.tier === "deep");
  const unreleased = site !== null && (site.setup_released_at === null || site.setup_stage !== null);
  const first = deep?.status === "running" || unreleased ? Math.max(alive(deep?.created_at), unreleased ? alive(site.setup_completed_at) : 0) : 0;

  const week = passes.find((pass) => pass.tier === "weekly"), none = week === undefined || week.status === "failed";
  const [asked] = none ? await opsEvents("test_customer_monday", { read: scan.domain }, { newest: true, limit: 1 }) : [];
  const queued = asked !== undefined && (week === undefined || Date.parse(asked.at) > Date.parse(week.created_at));
  const running = !none && (week.status === "running" || (week.digest_sent_at === null && (await opsEvents("monday_mail", { siteId: site!.id, code: week.id }, { limit: 1 })).length === 0));
  const weekly = running ? alive(week.created_at) : queued ? alive(asked.at) : 0;

  const until = Math.max(page, first, weekly);
  return { until: until === 0 ? null : new Date(until), first: first > 0, weekly: running || weekly > 0, week: none ? undefined : week, asked: queued ? asked.code : undefined };
}

async function nextOf(s: State, now: Date): Promise<Standing> {
  const scans = await scansOf(s, now);
  const still = { runsUntil: scans.until, weekBegins: null };
  const waits = (waiting: Waiting) => ({ ...still, next: null, waiting });
  /** One past its bound is dead and never finishes. */
  const runs = (waiting: Waiting) => waits(scans.until === null ? "scan_stopped" : waiting);
  const step = (name: TimedStep, dueAt: Date = now, subject?: string) => ({ ...still, next: { step: name, dueAt }, waiting: null, ...(subject === undefined ? {} : { subject }) });
  const { lead, user, site } = s;
  if (user === null || site === null) {
    if (lead === null) return waits("website");
    if (lead.first_page_state === "pending") return scans.until === null ? step("lead_page") : waits("page");
    if (lead.first_page_state !== "sent") return waits("page_unstored");
    if ([null, "waiting", "running"].includes(lead.sequence_state) && !heldForLastDay(now)) return step("lead_mail", at(lead.next_touch_at));
    return testValuesMissing().length === 0 ? waits("payment") : step("open_account");
  }
  if (user.cancelled_at !== null) return user.winback_sent_at === null ? step("winback", addDays(at(user.paid_through), RETENTION_MAIL.winbackAfterAccessDays)) : waits("finished");
  if (site.setup_completed_at === null) {
    const offsetH = SETUP_REMINDER_OFFSETS_H[site.setup_reminders_sent];
    return offsetH === undefined ? waits("setup") : step("setup_reminder", new Date(Date.parse(site.created_at) + offsetH * 3_600_000));
  }
  // A first scan that ended short is measured once more after the release.
  if (site.setup_released_at === null || scans.first) return runs("first_scan");

  const page = rowsOf(await db().from("publications").select("id, verify, verify_due_at").eq("site_id", site.id).not("published_at", "is", null).order("published_at").limit(1))[0];
  if (page === undefined) {
    const { publishDueAt } = await import("@/lib/publish/attempt/window");
    for (const draft of rowsOf(await db().from("drafts").select("id").eq("site_id", site.id).in("state", ["in_review", "approved"]).order("scheduled_for").limit(3))) {
      const due = await publishDueAt(draft.id);
      if (due !== null) return step("publish", due.at, draft.id);
    }
  } else if (page.verify === null && page.verify_due_at !== null) return step("live_check", at(page.verify_due_at), page.id);

  if (scans.weekly) return runs("weekly_scan");
  if (scans.week === undefined) {
    const at = { at: now, zone: siteZone(site.timezone) };
    if (!weekHasBegun(at)) return { ...waits("week"), weekBegins: nextDueAfter(at) };
    // A subject here says the week's dates have moved already, and its scan never came.
    return step("monday", nextDueAfter(at), scans.asked);
  }
  if (scans.week.digest_sent_at === null) return step("monday_mail", now, scans.week.id);
  return step("end_access", at(user.paid_through));
}

/** Where the test customer stands, or `null` with none. */
export async function readWalk(now: Date): Promise<Walk | null> {
  const s = await current();
  if (s === null) return null;
  const address = ownerAlias(s.scan.domain);
  const [{ next, waiting, runsUntil, weekBegins }, mails, unstored] = await Promise.all([nextOf(s, now), opsEvents("test_customer_mail", { read: address }), opsEvents("test_customer_unstored", { read: s.scan.domain })]);
  return {
    domain: s.scan.domain,
    address,
    startedAt: at(s.scan.created_at),
    signedInAt: s.user?.first_signed_in_at == null ? null : at(s.user.first_signed_in_at),
    waiting,
    runsUntil,
    weekBegins,
    next,
    payment: waiting === "payment" ? await (await import("./checkout")).testPayment(s.scan.domain, now) : null,
    opensCheckout: s.user === null || s.site === null ? testValuesMissing().length === 0 : null,
    missing: next?.step === "open_account" ? testValuesMissing() : [],
    mails: mails.map((row) => ({ kind: row.code, at: at(row.at) })),
    unstored: [...new Map(unstored.map((row) => [row.code, { step: row.code, at: at(row.at) }])).values()],
  };
}

/** Makes the one test customer: a website nobody has entered yet, on a row that holds no page. */
export async function startTestCustomer(): Promise<{ scanId: string; domain: string } | null> {
  if ((await current()) !== null) return null;
  const made = { scanId: crypto.randomUUID(), domain: newTestDomain() };
  rowsOf(await db().from("scans").insert({ id: made.scanId, domain: made.domain, tier: TIER, status: "done" }).select("id"));
  // Two presses at once each made one: the older stands.
  if ((await current())?.scan.id === made.scanId) return made;
  rowsOf(await db().from("scans").delete().eq("id", made.scanId).select("id"));
  return null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A row with every instant and day in it `days` earlier: the columns that changed. */
function earlier<T extends object>(row: T, days: number): Partial<T> {
  const move = movedTo("", { shiftMs: -days * DAY_MS });
  const day = (value: unknown): unknown => (typeof value === "string" && DAY.test(value) ? new Date(Date.parse(value) - days * DAY_MS).toISOString().slice(0, 10) : value);
  const deep = (value: unknown): unknown => (Array.isArray(value) ? value.map(deep) : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([key, member]) => [key, deep(member)])) : day(move(value)));
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, deep(value)]).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(row[key as keyof T]))) as Partial<T>;
}

type Dated = "leads" | "sites" | "users" | "drafts" | "publications";

async function movedBack(table: Dated, id: string, days: number): Promise<void> {
  const row = rowsOf<object>(await db().from(table).select("*").eq("id", id).limit(1))[0]!;
  rowsOf(await db().from(table).update(earlier(row, days) as TablesUpdate<typeof table>).eq("id", id).select("id"));
}

const DATED = ["scans", "opportunities", "drafts", "publications"] as const;

/** A week passes for the site: every date its rows hold is a week older. Oldest first, so no two rows meet on one day.
 *  The site's own row goes first and only from the `created_at` the press read, so of two presses one moves the week. */
async function passWeek(siteId: string, standing: string): Promise<boolean> {
  const site = rowsOf(await db().from("sites").select("*").eq("id", siteId).limit(1))[0]!;
  if (rowsOf(await db().from("sites").update(earlier(site, 7)).eq("id", siteId).eq("created_at", standing).select("id")).length === 0) return false;
  for (const table of DATED) {
    const rows = rowsOf<{ id: string }>(await everyRow(() => db().from(table).select("*").eq("site_id", siteId).order("id")));
    const order = (row: object) => String((row as { scheduled_for?: string }).scheduled_for ?? (row as { week_start?: string }).week_start ?? "");
    for (const row of rows.sort((x, y) => order(x).localeCompare(order(y)))) {
      const change = earlier(row, 7) as TablesUpdate<typeof table>;
      if (Object.keys(change).length > 0) rowsOf(await db().from(table).update(change).eq("id", row.id).select("id"));
    }
  }
  for (const row of rowsOf(await db().from("draft_days").select("*").eq("site_id", siteId).order("publish_date"))) {
    rowsOf(await db().from("draft_days").update(earlier(row, 7)).eq("site_id", siteId).eq("publish_date", row.publish_date).select("site_id"));
  }
  return true;
}

/** Moves one row's dates back by the whole days until `due` has come. */
async function untilDue(table: Dated, id: string, due: Date, now: Date): Promise<void> {
  const days = Math.ceil((due.getTime() - now.getTime()) / DAY_MS);
  if (days > 0) await movedBack(table, id, days);
}

/** An account as a paid checkout opens it, with no payment and no place taken: the way while the test values are not set. */
async function openAccount(s: State, now: Date): Promise<void> {
  const [{ accountStore }, { convertLead }, { sendSignInLink }] = await Promise.all([import("@/lib/account/store"), import("@/lib/account/provisioning/lead-conversion"), import("@/lib/account/provisioning/sign-in-mail")]);
  const store = accountStore(), email = ownerAlias(s.scan.domain);
  let userId = s.user?.id;
  if (userId === undefined) {
    const added = await store.insertAccount({ email, checkoutSessionId: null, stripeCustomerId: null });
    if (!added.ok) throw new Error("test customer: could not open the account");
    userId = added.id;
  }
  rowsOf(await db().from("users").update({ plan_status: "active", paid_through: addDays(now, PLAN_DAYS).toISOString() }).eq("id", userId).select("id"));
  const site = await store.insertSite({ userId, domain: s.scan.domain, provisionedFromScanId: s.lead!.scan_id, isTest: true });
  if (!site.ok) throw new Error("test customer: could not add the site");
  await convertLead({ email, scanId: s.lead!.scan_id }, now);
  await sendSignInLink({ userId, email, afterPayment: { siteId: site.id, place: null, subscriptionId: null, mode: "main" } });
}

/** Runs the step the owner was shown, once its time has come for the test customer; `false` where it is no longer the next one. */
export async function nextStep(shown: string, now: Date, send: Send): Promise<boolean> {
  const s = await current();
  if (s === null) return false;
  const { next, subject } = await nextOf(s, now);
  if (next === null || next.step !== shown) return false;
  const { lead, site, user } = s;
  const step = next.step;
  if (step === "lead_page") await (await import("@/lib/mail/leads/giveaway")).deliverFirstPage(lead!.id, now);
  else if (step === "lead_mail") {
    const { advanceSequences } = await import("@/lib/mail/leads/sequence");
    // The first pass releases the sequence, whose first mail is then a day or more away.
    if (lead!.sequence_state !== "running") await advanceSequences(now, s.scan.domain);
    const held = (await current())!.lead!;
    if (held.next_touch_at !== null) await untilDue("leads", held.id, at(held.next_touch_at), now);
    await advanceSequences(now, s.scan.domain);
  } else if (step === "open_account") await openAccount(s, now);
  else if (step === "setup_reminder") {
    await untilDue("sites", site!.id, next.dueAt, now);
    await (await import("@/lib/mail/setup/reminders")).sendSetupReminder(site!.id, now);
  } else if (step === "publish") {
    // A first page goes live on its window alone, on the day it is dated: only a later page's whole row moves back.
    const first = rowsOf(await db().from("drafts").update({ veto_deadline: now.toISOString(), scheduled_for: localDay(now, siteZone(site!.timezone)) }).eq("id", subject!).eq("meta->>first_page", "true").select("id"));
    if (first.length === 0) await untilDue("drafts", subject!, next.dueAt, now);
    await (await import("@/jobs/engine")).publishDue({ draftId: subject!, now });
  } else if (step === "live_check") {
    await untilDue("publications", subject!, next.dueAt, now);
    await (await import("@/jobs/engine")).verifyLive({ publicationId: subject! });
  } else if (step === "monday") {
    const zone = siteZone(site!.timezone), weekStart = weekStartFor({ at: now, zone });
    // Said before any date moves, so a press that reads the moved dates reads this too.
    await writeOpsEvents("test_customer_monday", { code: weekStart, read: s.scan.domain });
    if (subject === undefined && !(await passWeek(site!.id, site!.created_at))) return false;
    await send("weekly/refresh", [{ key: `weekly:${site!.id}:${weekStart}:${now.toISOString()}`, data: { siteId: site!.id, domain: site!.domain, zone, weekStart, at: now.toISOString() } }]);
  } else if (step === "monday_mail") {
    const zone = siteZone(site!.timezone);
    await (await import("@/lib/mail/weekly/owed")).sendOwedMail({ siteId: site!.id, scanId: subject!, weekStart: weekStartFor({ at: now, zone }), zone, now });
  } else if (step === "end_access") {
    const ended = await (await import("@/lib/account/billing/end-now")).endSubscriptionNow(user!.id, now);
    if (!ended.ok) throw new Error("test customer: could not end the access");
    // As the maintenance job asks: with pages hosted the first is the one mail, and the second sends nothing.
    await (await import("@/lib/account/billing")).sendHostingEndNotice(site!.id);
    await (await import("@/lib/mail/retention")).sendCancellation(user!.id, now);
  } else {
    await untilDue("users", user!.id, next.dueAt, now);
    await (await import("@/lib/mail/retention")).sendWinback(user!.id, now);
  }
  return true;
}

function gone(deleted: { error: { message: string } | null }): void {
  if (deleted.error !== null) throw new Error(`test customer: could not delete a row: ${deleted.error.message}`);
}

/** Purges the account at the test customer's address, where there is one, and what is kept of an address after a purge. */
async function accountGone(address: string, now: Date): Promise<void> {
  for (const { id } of rowsOf(await db().from("users").select("id").eq("email", address))) {
    const { lifecycleStore } = await import("@/lib/account/lifecycle/store");
    const due = await lifecycleStore().stampTombstone(id, { deletedAt: now, purgeDueAt: now });
    if (!due.ok) throw new Error("test customer: could not mark the account due");
    await (await import("@/lib/account/lifecycle")).purgeAccount(id);
  }
  gone(await db().from("ops_events").delete().eq("read", address));
  for (const table of ["churned_contacts", "email_suppressions"] as const) gone(await db().from(table).delete().eq("email", address.toLowerCase()));
}

/** Everything of the test customer's: the account by the one purge, then what a purge leaves of a visitor. Pressed again, it finishes.
 *  Refused while its page or a scan is made, whose late writes would outlive it. */
export async function deleteTestCustomer(now: Date): Promise<boolean> {
  const found = await current();
  if (found === null || (await scansOf(found, now)).until !== null) return false;
  const { domain } = found.scan, address = ownerAlias(domain);
  // Once nothing refuses the delete and before any row goes, so a Stripe that does not answer leaves all of it to the next press.
  await (await import("./checkout")).endTestPayments(domain);
  // Read again: a payment that arrived meanwhile has opened an account, and with its checkout forgotten none starts from here.
  await accountGone(address, now);
  const scans = rowsOf(await db().from("scans").select("id").eq("domain", domain)).map((row) => row.id);
  gone(await db().from("leads").delete().eq("domain", domain));
  for (const table of ["fetch_facts", "fetch_text", "fetches"] as const) gone(await db().from(table).delete().in("scan_id", scans));
  gone(await db().from("site_profiles").delete().eq("domain", domain));
  gone(await db().from("ops_events").delete().eq("read", domain));
  // Last of these, since the scan is what a second press finds the rest by.
  gone(await db().from("scans").update({ supersedes_scan_id: null }).eq("domain", domain));
  gone(await db().from("scans").delete().eq("domain", domain));
  (await import("@/lib/scan/report-cache")).invalidateReport(domain);
  // Once more: a payment event already past its checks may have written its account since.
  await accountGone(address, now);
  return true;
}
