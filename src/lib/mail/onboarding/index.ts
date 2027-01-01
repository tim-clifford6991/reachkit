// SPEC §8, Onboarding mails — the first day's two pieces of news after payment: what the first check found, and the address
// connected. The first page's own mail brings both (`newsToJoin`); each is a mail of its own only where that one is not
// coming, and the connected one also once it has waited `MAIL_JOIN_H`. Each trigger only asks; each mail is claimed on its `sites` stamp before the send, so a second delivery
// of any trigger sends nothing, and one that waits or failed is the maintenance tick's (*Sent, or stores why*).
import { hasEnded } from "@/lib/account/billing";
import { MAIL_JOIN_H } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { trackedRivals } from "@/lib/market/rivals/tracked";
import { committedWeek } from "@/lib/opportunities";
import { opportunityStore } from "@/lib/opportunities/store";
import { firstWaiting } from "@/lib/publish/publishable/first";
import { liveDestinations } from "@/lib/publish/destinations/store";
import { lastPass } from "@/lib/scan/deep/pass-end";
import { passProgressFor } from "@/lib/scan/deep/progress";
import { localDay, siteZone } from "@/lib/scan/weekly/week";
import { sendOnce } from "../once";
import { sendEmail } from "../send";
import { isBareName } from "@/lib/market/homepage";
import { readHomepage } from "@/lib/market/homepage-store";
import { buildConnected, buildHomepageLive, buildSetupDone } from "../templates/account/onboarding";
import type { AccountMail } from "../templates/magic-link";
import { holdMail, mailWaits, owedSince, oweMail } from "../unsent";

type Stamp = "setup_done_mail_sent_at" | "connected_mail_sent_at";

interface SiteRow {
  id: string;
  user_id: string;
  domain: string;
  category: string | null;
  timezone: string | null;
  setup_completed_at: string | null;
  setup_done_mail_sent_at: string | null;
  connected_mail_sent_at: string | null;
}

const SITE_COLUMNS =
  "id, user_id, domain, category, timezone, setup_completed_at, setup_done_mail_sent_at, connected_mail_sent_at";

const JOIN_MS = MAIL_JOIN_H * 3_600_000;

/** Due now, or held: a check of the site is running, or the page-ready mail will bring its news. */
type Due = (() => Promise<AccountMail>) | "waits" | null;

const STAMPS = { "setup-done": "setup_done_mail_sent_at", connected: "connected_mail_sent_at" } as const satisfies Record<string, Stamp>;

/** Sends whichever onboarding mail is due for the site, in order; one that waits or fails is left to the maintenance tick.
 *  Never throws: a trigger is setup, a pass or a check. */
export async function sendOnboardingMails(siteId: string, now: Date = new Date()): Promise<void> {
  for (const mail of ["setup-done", "connected"] as const) {
    const unsent = await tryOnboardingMail(mail, siteId, now);
    // Another run is sending this one, and asks about the next itself.
    if (unsent === "taken") return;
    if (unsent === "waits") await holdMail({ mail, id: siteId }, siteId, now);
    else if (unsent !== null) await oweMail({ mail, id: siteId }, unsent, siteId);
  }
}

/** One try of one mail: `null` once sent, not due or stopped; `taken` while another run sends it, `waits` while it is held (`Due`); otherwise why it did not go. */
export async function tryOnboardingMail(mail: keyof typeof STAMPS, siteId: string, now: Date = new Date()): Promise<string | null> {
  try {
    const site = await readSite(siteId);
    if (site === null || site[STAMPS[mail]] !== null) return null;
    if ((await mailWaits(`${mail}/${siteId}`)) === "stopped") return null;
    // Asked before what is due, so a mail held for somebody who has left is dropped, not kept waiting.
    const to = await emailOf(site.user_id, now);
    if (to === null) return null;
    const build = mail === "setup-done" ? await setupDoneDue(site, now) : await connectedDue(site, now);
    if (build === "waits") return "waits";
    if (build === null) return null;
    const result = await sendOnce(onSite(site, STAMPS[mail], to, now, build));
    return result.sent ? null : result.reason;
  } catch {
    return "store";
  }
}

async function readSite(siteId: string): Promise<SiteRow | null> {
  const { data, error } = await dbAdmin().from("sites").select(SITE_COLUMNS).eq("id", siteId).limit(1);
  if (error !== null) throw new Error(`sendOnboardingMails: ${error.message}`);
  const row = data?.[0];
  // Both mails name the address, so a site without one is due neither.
  return row === undefined || row.domain === null ? null : { ...row, domain: row.domain };
}

/** Where the mail goes; `null` once the customer has left, by deletion or because access ended with no plan running. */
async function emailOf(userId: string, now: Date): Promise<string | null> {
  const { data, error } = await dbAdmin().from("users").select("email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at").eq("id", userId).limit(1);
  if (error !== null) throw new Error(`sendOnboardingMails: ${error.message}`);
  const user = data[0];
  return !user || user.deleted_at || hasEnded(user, now) ? null : user.email;
}

/** Whether the site's first page-ready mail is still to come: its page is being researched or written, or waits to be told. */
async function pageMailToCome(site: SiteRow, setupAt: string, now: Date): Promise<boolean> {
  const { data, error } = await dbAdmin().from("drafts").select("state, told").eq("site_id", site.id);
  if (error !== null) throw new Error(`sendOnboardingMails: ${error.message}`);
  // A failed try is kept on `told` too, without the pair a telling that is settled has.
  if (data.some((page) => (page.told as { pair?: unknown } | null)?.pair !== undefined)) return false;
  if (data.some((page) => page.state === "generating" || page.state === "in_review")) return true;
  // The page asked for as setup finishes has no row until it is being written.
  return now.getTime() - Date.parse(setupAt) < JOIN_MS || (await passProgressFor(site.id, now)).running;
}

/** Setup finished, the newest pass has ended, and no page-ready mail is coming to bring it. */
async function setupDoneDue(site: SiteRow, now: Date): Promise<Due> {
  if (site.setup_completed_at === null) return null;
  const pass = await lastPass(site.id);
  if (pass === null) return null;
  // A pass that dies half way asks for no mail, so the tick keeps asking.
  if (pass.kind === "running") return "waits";
  return (await pageMailToCome(site, site.setup_completed_at, now)) ? "waits" : () => setupDoneMail(site, now);
}

/** The address is live. It waits for the page-ready mail, but never past `MAIL_JOIN_H`; with none coming, setup done goes first, or has used its tries. */
async function connectedDue(site: SiteRow, now: Date): Promise<Due> {
  const host = site.setup_completed_at === null ? null : await connectedHost(site);
  if (host === null) return null;
  // Its homepage is news of its own, and no other mail brings it.
  if (isBareName(host)) return () => connectedMail(site, host, now);
  if (await pageMailToCome(site, site.setup_completed_at!, now)) {
    const since = (await owedSince({ mail: "connected", id: site.id })) ?? now;
    if (now.getTime() - since.getTime() < JOIN_MS) return "waits";
  } else if (site.setup_done_mail_sent_at === null && (await mailWaits(`setup-done/${site.id}`)) !== "stopped") return null;
  return () => connectedMail(site, host, now);
}

/** The first day's news no mail has brought yet, which the page-ready mail carries. */
export interface JoinedNews {
  /** `n` searches found; `null` where already told, not measured or none. */
  readonly found: { readonly domain: string; readonly n: number } | null;
  readonly connected: boolean;
  /** Stamps both as told, once that mail has gone: a retry before it composes the same mail under the same key. */
  told(): Promise<void>;
}

export async function newsToJoin(siteId: string, now: Date): Promise<JoinedNews> {
  const site = await readSite(siteId);
  const setup = site !== null && site.setup_done_mail_sent_at === null;
  const host = site !== null && site.connected_mail_sent_at === null ? await connectedHost(site) : null;
  const connected = host !== null && !isBareName(host);
  const n = setup ? ((await searchesFound(siteId)).n ?? 0) : 0;
  return {
    found: site === null || n === 0 ? null : { domain: site.domain, n },
    connected,
    async told() {
      for (const stamp of [...(setup ? [STAMPS["setup-done"]] : []), ...(connected ? [STAMPS.connected] : [])]) await setStamp(siteId, stamp, now);
    },
  };
}

/** Sets an unset stamp; whether this run set it. */
async function setStamp(siteId: string, stamp: Stamp, now: Date): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").update({ [stamp]: now.toISOString() } as TablesUpdate<"sites">).eq("id", siteId).is(stamp, null).select("id");
  if (error !== null) throw new Error(`sendOnboardingMails: ${error.message}`);
  return (data ?? []).length > 0;
}

/** The mail's claim and release on its `sites` stamp. */
function onSite(site: SiteRow, stamp: Stamp, to: string, now: Date, build: () => Promise<AccountMail>): Parameters<typeof sendOnce>[0] {
  const at = now.toISOString();
  return {
    kind: "account",
    subjectId: site.id,
    claim: () => setStamp(site.id, stamp, now),
    // The site and the stamp in the vendor key, so two sites, or two onboarding mails, are two mails.
    send: async () => sendEmail({ kind: "account", to, event: `${stamp}/${site.id}`, ...(await build()) }),
    async release() {
      const { error } = await dbAdmin().from("sites").update({ [stamp]: null } as TablesUpdate<"sites">).eq("id", site.id).eq(stamp, at);
      if (error !== null) throw new Error(error.message);
    },
  };
}

/** The searches the first check found to write for; a short pass that found none did not measure none. */
async function searchesFound(siteId: string): Promise<{ n: number | null; partial: boolean }> {
  const [pass, waiting] = await Promise.all([lastPass(siteId), opportunityStore().countUnused(siteId)]);
  const partial = pass?.kind !== "ended" || pass.end.outcome !== "done";
  return { n: partial && waiting === 0 ? null : waiting, partial };
}

async function setupDoneMail(site: SiteRow, now: Date): Promise<AccountMail> {
  const [{ n, partial }, rivals, week, host, home] = await Promise.all([searchesFound(site.id), trackedRivals(site.id), committedWeek(site.id), connectedHost(site), readHomepage(site.id)]);
  return buildSetupDone({
    domain: site.domain,
    market: site.category?.trim() || null,
    rivals,
    searches: n,
    partial,
    connected: host !== null,
    homepage: home !== null,
    week: week.days.flatMap((day) =>
      day.opportunity.targetQuery === null ? [] : [{ date: day.date, search: day.opportunity.targetQuery }]
    ),
    planHref: new URL("/app/calendar", env.NEXT_PUBLIC_APP_URL).toString(),
    at: now,
  });
}

/** The address pages go live at, once the domain list says live. */
async function connectedHost(site: SiteRow): Promise<string | null> {
  const destination = (await liveDestinations(site.id))[0];
  return destination?.hostname_state === "live" ? destination.hostname : null;
}

async function connectedMail(site: SiteRow, host: string, now: Date): Promise<AccountMail> {
  // Only a written page has a day of its own to name.
  const first = await firstWaiting(site.id, now).catch(() => null);
  const firstDay = first === null ? null : localDay(first.at, siteZone(site.timezone));
  return isBareName(host) ? buildHomepageLive({ host, firstDay, businessHref: new URL("/app/business", env.NEXT_PUBLIC_APP_URL).toString() }) : buildConnected({ host, firstDay });
}
