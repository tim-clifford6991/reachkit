// The owner's one way to add a real business's site as an unpaid test site: an account no one paid for, so it never has
// access or a destination, mailed only at the owner's alias, and its first pass sent once.
import { createHash } from "node:crypto";
import { z } from "zod";
import { purgeAccount } from "@/lib/account/lifecycle";
import { lifecycleStore } from "@/lib/account/lifecycle/store";
import { isOwnerSite } from "@/lib/account/owner";
import { accountStore } from "@/lib/account/store";
import { env } from "@/lib/config/env";
import { BOX_TRIGGER_CAP, CAPS, RUN_MAX_C, TEST_SITES_MAX } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { SUPPORTED_LOCALES, type Country } from "@/lib/locale/locales";
import { writeSiteLocale } from "@/lib/locale/site";
import { writePlace } from "@/lib/market/infer/stored";
import { parseDomain } from "@/lib/scan/domain";
import { claimBoxTrigger, opsEventHeld } from "./events";
import type { Answer, Send } from "./trigger";

const NO_SITE = "00000000-0000-0000-0000-000000000000";

const validZone = (zone: string): boolean => { try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; } };

export const SiteBody = z.strictObject({
  kind: z.literal("site"),
  domain: z.string().refine((domain) => parseDomain(domain).ok),
  country: z.enum(SUPPORTED_LOCALES.map((locale) => locale.country) as [Country, ...Country[]]),
  zone: z.string().refine(validZone),
  place: z.string().trim().min(1).optional(),
});

export const ForgetBody = z.strictObject({ kind: z.literal("forget"), domain: z.string().refine((domain) => parseDomain(domain).ok) });

/** The owner's first address with a plus tag the domain fixes, so a repeat finds the same account and the tag never spells the business. */
function aliasOf(domain: string): string {
  const [local, host] = env.OWNER_EMAILS[0]!.split("@");
  return `${local}+test-${createHash("sha256").update(domain).digest("hex").slice(0, 8)}@${host}`;
}

/** Whether the box may run the site it names: a marked test site, or the owner's own, which is never marked. */
export async function boxMayRun(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("is_test").eq("id", siteId);
  if (error !== null) throw new Error(`test site: could not read the site: ${error.message}`);
  return data[0]?.is_test === true || isOwnerSite(siteId);
}

/** Whether a run spending up to `runC` would take the test sites' shared day past `CAPS.TEST_DAY_C`, or leave the product's
 *  day without one full page (`CAPS.DRAFT_C`); a day that cannot be read has none. Checked only at the start, so the run's
 *  whole budget is counted then, and a scheduled morning page always finds a page's room however far a started run goes. */
export async function dayRefused(siteId: string, now: Date, runC: number): Promise<boolean> {
  const daily = await import("@/lib/costs/daily");
  const tests = await dbAdmin().from("sites").select("id").eq("is_test", true);
  if (tests.error !== null) return true;
  const ids = [...new Set([siteId, ...tests.data.map((row) => row.id)])];
  const [sites, day, ceiling] = await Promise.all([Promise.all(ids.map((id) => daily.readSiteDaySpendCents(id, now))), daily.readDaySpendCents(now), daily.readDayCeilingCents(now)]);
  if (sites.includes(null) || day === null) return true;
  return sites.reduce<number>((sum, cents) => sum + (cents ?? 0), 0) + runC > CAPS.TEST_DAY_C || day + runC + CAPS.DRAFT_C > ceiling;
}

/** Refused at 0¢ before any write (a non-test site's domain, a full set of test sites, a full test day); a domain already a
 *  test site creates and sends nothing; else one account, one site and one claimed first pass. */
export async function addTestSite(body: z.infer<typeof SiteBody>, now: Date, send: Send): Promise<Answer> {
  const db = dbAdmin();
  const parsed = parseDomain(body.domain);
  if (!parsed.ok) return { status: 400, body: { error: "bad_body" } };
  const domain = parsed.domain, code = `site:${now.toISOString().slice(0, 10)}:1`;
  const held = await db.from("sites").select("id, is_test").eq("domain", domain);
  if (held.error !== null) throw new Error(`test site: could not read the domain: ${held.error.message}`);
  if (held.data.some((row) => !row.is_test)) return { status: 409, body: { error: "not_a_test_site" } };
  if (held.data.length > 0) return repeat(held.data[0]!.id, code);
  const tests = await db.from("sites").select("id", { count: "exact", head: true }).eq("is_test", true);
  if (tests.error !== null) throw new Error(`test site: could not count the test sites: ${tests.error.message}`);
  if ((tests.count ?? 0) >= TEST_SITES_MAX) return { status: 409, body: { error: "test_sites_full" } };
  if (await dayRefused(NO_SITE, now, RUN_MAX_C.first)) return { status: 429, body: { error: "spend_ceiling" } };

  const store = accountStore(), email = aliasOf(domain);
  const added = await store.insertAccount({ email, checkoutSessionId: null, stripeCustomerId: null });
  const prior = added.ok || added.conflict === undefined ? null : await store.accountByEmail(email);
  const userId = added.ok ? added.id : prior?.ok === true ? prior.account?.id : undefined;
  if (userId === undefined) return { status: 503, body: { error: "unavailable" } };
  const site = await store.insertSite({ userId, domain, provisionedFromScanId: null });
  if (!site.ok && site.conflict === true) {
    // A concurrent call for the same domain added it first.
    const own = await store.siteForAccount(userId);
    return own.ok && own.siteId !== null ? repeat(own.siteId, code) : { status: 409, body: { error: "retry" } };
  }
  if (!site.ok) throw new Error("test site: could not add the site");
  const siteId = site.id;
  // Three reminders sent, so the setup reminder never picks it.
  const marked = await db.from("sites").update({ is_test: true, timezone: body.zone, setup_completed_at: now.toISOString(), setup_reminders_sent: 3 }).eq("id", siteId);
  if (marked.error !== null) throw new Error(`test site: could not mark the site: ${marked.error.message}`);
  await writeSiteLocale(siteId, SUPPORTED_LOCALES.find((locale) => locale.country === body.country)!);
  await writePlace(siteId, body.place);

  const claim = await claimBoxTrigger({ siteId, code, key: `first:${siteId}`, at: now, cap: BOX_TRIGGER_CAP.site });
  if (claim === "unclaimed") return { status: 503, body: { error: "unclaimed" } };
  if (claim !== "claimed") return { status: 429, body: { kind: "site", count: BOX_TRIGGER_CAP.site, cap: BOX_TRIGGER_CAP.site } };
  try {
    await send("weekly/refresh", [{ key: `first:${siteId}`, data: { siteId, domain, first: true } }]);
  } catch {
    return { status: 502, body: { error: "unsent", code } };
  }
  return { status: 202, body: { siteId, key: `first:${siteId}` } };
}

async function repeat(siteId: string, code: string): Promise<Answer> {
  return (await opsEventHeld("box_trigger", siteId, code)) ? { status: 429, body: { kind: "site", count: BOX_TRIGGER_CAP.site, cap: BOX_TRIGGER_CAP.site } } : { status: 200, body: { siteId, created: false } };
}

/** Refused at 0¢ before any write for the owner's own site and for any that is not a test site; else the account purge,
 *  the one deleter. Not `deleteAccount`: it ends the caller's own session, and a box call has none. */
export async function forgetTestSite(body: z.infer<typeof ForgetBody>, now: Date): Promise<Answer> {
  const parsed = parseDomain(body.domain);
  if (!parsed.ok) return { status: 400, body: { error: "bad_body" } };
  const held = await dbAdmin().from("sites").select("id, user_id, is_test").eq("domain", parsed.domain);
  if (held.error !== null) throw new Error(`test site: could not read the domain: ${held.error.message}`);
  const site = held.data[0];
  if (site !== undefined && (await isOwnerSite(site.id))) return { status: 409, body: { error: "owner_site" } };
  if (held.data.length !== 1 || site?.is_test !== true) return { status: 409, body: { error: "not_a_test_site" } };
  // Due now, so a purge that stops after the site row is finished by the account-maintenance tick.
  const due = await lifecycleStore().stampTombstone(site.user_id, { deletedAt: now, purgeDueAt: now });
  if (!due.ok) throw new Error("test site: could not mark the account due");
  await purgeAccount(site.user_id);
  return { status: 200, body: { kind: "forget", domain: parsed.domain } };
}
