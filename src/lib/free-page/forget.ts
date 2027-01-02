// What a visitor gave the free page flow goes for good: 12 months after the request, 30 days for a website without an address, with the
// account that came from it, or when its giver asks. An account's own stays while the account does, and a website's shared page while
// someone else's request reads it. Counts are logged, never an address, a website or a word. An opt-out is kept, so nobody is mailed again.
import { FREE_PAGE } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import type { Checkout } from "@/lib/mail/leads/checkouts";
import { normaliseAddress } from "@/lib/mail/leads/suppress";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { OWNERS, TIER } from "./store";

/** Rows one statement deletes, and one batch of the daily job: ten visits can hold 500 page reads, each with its html. */
const BATCH = 10;

export interface GoingLead {
  readonly id: string;
  readonly scanId: string;
  readonly domain: string;
}

type Read<T> = { data: T[] | null; error: { message: string } | null };
function read<T>(what: string, { data, error }: Read<T>): T[] {
  if (error !== null || data === null) throw new Error(`free-page.${what}: ${error?.message ?? "no answer"}`);
  return data;
}

const LEAD = "id, email, domain, scan_id, page_delivered_at, sequence_started_at, first_page_first_attempt_at, dropped_at, scans!inner(tier, created_at)";

/** The sites that came from these visits, by visit: bought from it, or with a topic taken from its page. */
async function boughtFrom(scanIds: readonly string[]): Promise<Map<string, string>> {
  const topics = read("boughtFrom", await everyRow((part) => dbAdmin().from("opportunities").select("id, scan_id, site_id").in("scan_id", part).order("id"), scanIds));
  const sites = read("boughtFrom", await everyRow((part) => dbAdmin().from("sites").select("id, provisioned_from_scan_id").in("provisioned_from_scan_id", part).order("id"), scanIds));
  return new Map([...topics.map((topic) => [topic.scan_id, topic.site_id] as const), ...sites.map((site) => [site.provisioned_from_scan_id!, site.id] as const)]);
}

/** Of these leads, those no account came from: neither the site bought from the lead's own visit nor an account at its address. */
async function withoutAccount<T extends { email: string; scan_id: string; scans: { tier: string } }>(leads: readonly T[]): Promise<T[]> {
  if (leads.length === 0) return [];
  const bought = await boughtFrom(leads.filter((lead) => lead.scans.tier === TIER).map((lead) => lead.scan_id));
  const accounts = new Set(read("withoutAccount", await everyRow(() => dbAdmin().from("users").select("id, email").order("id"))).map((user) => normaliseAddress(user.email)));
  return leads.filter((lead) => !bought.has(lead.scan_id) && !accounts.has(normaliseAddress(lead.email)));
}

const going = (lead: { id: string; scan_id: string; domain: string }): GoingLead => ({ id: lead.id, scanId: lead.scan_id, domain: lead.domain });

const VISIT = "id, domain, created_at, came_from, free_page_state, words:first_page->>sentence, leads(id), sites!sites_provisioned_from_scan_id_fkey(id), opportunities(id, site_id)";
type Visit = { id: string; domain: string; created_at: string; came_from: string | null; free_page_state: string | null; words: unknown; leads: { id: string }[]; sites: { id: string }[]; opportunities: { id: string; site_id: string }[] };

const visitsOf = async (domains: readonly string[]): Promise<Visit[]> =>
  read("visitsOf", await everyRow((part) => dbAdmin().from("scans").select(VISIT).eq("tier", TIER).in("domain", part).order("id"), domains));

/** Visits to delete, and shared pages that stay for someone else. */
interface Going {
  readonly go: readonly Visit[];
  readonly stay: readonly string[];
}

/** A contact's link from the owner, still in its time: it reads its website's page as a request does. */
const isSent = (visit: Visit): boolean => visit.came_from === OWNERS && visit.sites.length === 0 && Date.parse(visit.created_at) >= Date.now() - FREE_PAGE.visitDays * DAY_MS;

/** Of these visits, those nothing names once `leads` and `sites` are gone, less each website's shared page that a request still standing in `around` reads. */
function unheld(visits: readonly Visit[], around: readonly Visit[], leads: ReadonlySet<string>, sites: readonly string[] = []): Going {
  const named = (visit: Visit): boolean => visit.leads.some((lead) => !leads.has(lead.id)) || visit.sites.some((site) => !sites.includes(site.id)) || visit.opportunities.some((topic) => !sites.includes(topic.site_id)) || isSent(visit);
  // Whoever gave their own words reads the page made from those.
  const reading = new Set(around.filter((visit) => named(visit) && visit.words === null).map((visit) => visit.domain));
  const loose = visits.filter((visit) => !named(visit));
  const stays = (visit: Visit): boolean => visit.free_page_state !== null && visit.words === null && reading.has(visit.domain);
  return { go: loose.filter((visit) => !stays(visit)), stay: loose.filter(stays).map((visit) => visit.id) };
}

async function each(ids: readonly string[], act: (part: string[]) => PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  for (let i = 0; i < ids.length; i += BATCH) {
    const { error } = await act(ids.slice(i, i + BATCH));
    if (error !== null) throw new Error(`free-page.forget: ${error.message}`);
  }
}

const dropLeads = (leads: readonly GoingLead[]) => each(leads.map((lead) => lead.id), (part) => dbAdmin().from("leads").delete().in("id", part));

/** Everything a visit holds of its visitor but the website, before the lead that leads to it goes: a run that breaks off then leaves no words behind.
 *  Dated as past its time, so the night takes what this run did not. No claim is left, so a run still writing cannot store its page. */
async function emptyVisits({ go: visits, stay }: Going): Promise<void> {
  const go = visits.map((visit) => visit.id);
  // A public report may rest on a home page read made for a visit, and still reads the same without it.
  for (const domain of new Set(visits.map((visit) => visit.domain))) await (await import("@/lib/scan/store")).storePublicReportAsRead(domain);
  for (const table of ["fetch_facts", "fetch_text", "fetches"] as const) await each(go, (part) => dbAdmin().from(table).delete().in("scan_id", part));
  const empty = { first_page: null, free_page_state: null, free_page_title: null, free_page_markdown: null, free_page_claimed_at: null, network_hash: null, ref: null, came_from: null, created_at: new Date(0).toISOString() };
  await each(go, (part) => dbAdmin().from("scans").update(empty).eq("tier", TIER).in("id", part));
  // The page is the website's; how its first reader came is not.
  await each(stay, (part) => dbAdmin().from("scans").update({ ref: null, came_from: null }).or("ref.not.is.null,came_from.not.is.null").in("id", part));
}

/** A lead or a site that came meanwhile refuses its visit's delete, and the next run decides again. */
const dropVisits = ({ go }: Going) => each(go.map((visit) => visit.id), (part) => dbAdmin().from("scans").delete().eq("tier", TIER).in("id", part));

/** Throws where Stripe could not be read to its end: nothing is deleted while someone may be paying for it. */
async function checkoutsOf(leads: readonly { email: string; scan_id: string }[], email: string | null, now: Date): Promise<(lead: { email: string; scan_id: string } | null) => Checkout[]> {
  if (leads.length === 0 && email === null) return () => [];
  const read = await (await import("@/lib/mail/leads/checkouts")).readCheckouts(now);
  if (read?.whole !== true) throw new Error("free-page.forget: checkouts unreadable");
  const at = (address: string | null, each: Checkout) => address !== null && each.email !== null && normaliseAddress(each.email) === normaliseAddress(address);
  return (lead) => read.list.filter((each) => (lead === null ? at(email, each) : each.scanId === lead.scan_id || at(lead.email, each)));
}

/** One batch of what is past its time; true while more is left. */
export async function forgetExpired(now: Date): Promise<boolean> {
  const year = new Date(now), month = new Date(now.getTime() - FREE_PAGE.visitDays * DAY_MS).toISOString();
  year.setUTCMonth(year.getUTCMonth() - FREE_PAGE.leadMonths);
  // A lead keeps no date of its request: one with no other date gets tonight's, in the column nothing else reads.
  const { error } = await dbAdmin().from("leads").update({ dropped_at: now.toISOString() }).is("page_delivered_at", null).is("sequence_started_at", null).is("first_page_first_attempt_at", null).is("dropped_at", null);
  if (error !== null) throw new Error(`free-page.forgetExpired: ${error.message}`);
  const old = read("forgetExpired", await everyRow(() => dbAdmin().from("leads").select(LEAD).lt("scans.created_at", year.toISOString()).order("id")));
  const due = (await withoutAccount(old)).filter((lead) => {
    const known = [lead.page_delivered_at, lead.sequence_started_at, lead.first_page_first_attempt_at, lead.dropped_at].filter((at) => at !== null);
    // None is a request of this minute.
    return known.length > 0 && known.every((at) => Date.parse(at) < year.getTime());
  });
  // Asked of Stripe only where a lead is due. A paid checkout counts as an unpaid one: its account may be a moment away.
  const checkouts = await checkoutsOf(due, null, now);
  const leads = due.filter((lead) => checkouts(lead).length === 0);

  const loose = read("forgetExpired", await everyRow(() => dbAdmin().from("scans").select(VISIT).eq("tier", TIER).lt("created_at", month).is("leads", null).is("sites", null).is("opportunities", null).order("id"))) as Visit[];
  const visits = unheld(loose, await visitsOf(loose.filter((visit) => visit.free_page_state !== null).map((visit) => visit.domain)), new Set());
  if (leads.length + visits.go.length > 0) console.log(JSON.stringify({ event: "free_page_expired", leads: leads.length, visits: visits.go.length, batch: BATCH }));
  await dropLeads(leads.slice(0, BATCH).map(going));
  const batch = { go: visits.go.slice(0, BATCH), stay: visits.stay };
  await emptyVisits(batch);
  await dropVisits(batch);
  // A lead's visit is due as soon as the lead is gone.
  return leads.length > 0 || visits.go.length > BATCH;
}

/** What goes with these leads and visits: their own visits at once, and each website's page row nobody reads any more. */
async function visitsWith(leads: readonly GoingLead[], own: readonly string[], sites: readonly string[] = []): Promise<Going> {
  const mine = new Set([...own, ...leads.map((lead) => lead.scanId)]);
  const domains = [...new Set([...leads.map((lead) => lead.domain), ...read("visitsWith", await everyRow((part) => dbAdmin().from("scans").select("id, domain").in("id", part).order("id"), own)).map((scan) => scan.domain)])];
  const around = await visitsOf(domains), lately = Date.now() - DAY_MS;
  // Another visitor's website of today may still be waiting for its address.
  return unheld(around.filter((visit) => mine.has(visit.id) || Date.parse(visit.created_at) < lately), around, new Set(leads.map((lead) => lead.id)), sites);
}

export interface Forgotten {
  /** Something was found and is gone: false for a count, a refusal, and where nothing was left to delete. */
  readonly deleted: boolean;
  readonly leads: number;
  readonly visits: number;
  /** Websites started and never paid for. */
  readonly starts: number;
  /** The leads an account came from, which go with the account. */
  readonly held: number;
  /** While a checkout may still become an account nothing is deleted: when to ask again. */
  readonly checkoutUntil: string | null;
}

/** One person's data on their request. Counts alone unless `confirm`. */
export async function forgetPerson(a: { email: string; confirm: boolean; now: Date }): Promise<Forgotten> {
  const email = normaliseAddress(a.email);
  const all = read("forgetPerson", await dbAdmin().from("leads").select(LEAD).eq("email", email));
  const checkouts = await checkoutsOf(all, email, a.now);
  const ends = [null, ...all].flatMap(checkouts).filter((each) => each.status !== "expired").map((each) => (each.status === "complete" ? each.createdAt + DAY_MS : each.endsAt)).filter((at) => at > a.now.getTime());
  const checkoutUntil = ends.length === 0 ? null : new Date(Math.max(...ends)).toISOString();
  const leads = (await withoutAccount(all)).map(going), visits = await visitsWith(leads, []);
  const { dropStarts, unpaidStartsOf } = await import("@/lib/site-start"), starts = await unpaidStartsOf(email);
  const goes = a.confirm && checkoutUntil === null;
  let kept = 0;
  if (goes) {
    await emptyVisits(visits);
    await dropLeads(leads);
    await dropVisits(visits);
    await dropStarts(starts);
    // The address of a deleted account, kept to invite it back.
    kept = read("forgetPerson", await dbAdmin().from("churned_contacts").delete().eq("email", email).select("email")).length;
  }
  return { deleted: goes && leads.length + visits.go.length + starts.length + kept > 0, leads: leads.length, visits: visits.go.length, starts: starts.length, held: all.length - leads.length, checkoutUntil };
}

export interface AccountPages {
  readonly siteIds: readonly string[];
  readonly leads: readonly GoingLead[];
  /** The visits its sites came from. */
  readonly visits: readonly string[];
  /** The websites its address started and never paid for. */
  readonly starts: readonly string[];
}

/** What an account being purged brought from the flow: read before its site goes, which names it. A lead another account bought from stays. */
export async function pagesOfAccount(a: { userId: string; siteIds: readonly string[] }): Promise<AccountPages> {
  const bases = read("pagesOfAccount", await everyRow((part) => dbAdmin().from("sites").select("id, scans!sites_provisioned_from_scan_id_fkey!inner(id, tier)").eq("scans.tier", TIER).in("id", part).order("id"), a.siteIds));
  const topics = read("pagesOfAccount", await everyRow((part) => dbAdmin().from("opportunities").select("id, scans!inner(id, tier)").eq("scans.tier", TIER).in("site_id", part).order("id"), a.siteIds));
  const visits = [...new Set([...bases, ...topics].map((row) => row.scans.id))];
  const email = read("pagesOfAccount", await dbAdmin().from("users").select("email").eq("id", a.userId).limit(1))[0]?.email;
  const leads = [
    ...(email === undefined ? [] : read("pagesOfAccount", await dbAdmin().from("leads").select(LEAD).eq("email", normaliseAddress(email)))),
    ...read("pagesOfAccount", await everyRow((part) => dbAdmin().from("leads").select(LEAD).in("scan_id", part).order("id"), visits)),
  ];
  const bought = await boughtFrom(leads.filter((lead) => lead.scans.tier === TIER).map((lead) => lead.scan_id));
  const own = leads.filter((lead) => {
    const site = bought.get(lead.scan_id);
    return site === undefined || a.siteIds.includes(site);
  });
  const starts = email === undefined ? [] : await (await import("@/lib/site-start")).unpaidStartsOf(normaliseAddress(email));
  return { starts, leads: [...new Map(own.map((lead) => [lead.id, going(lead)])).values()], visits, siteIds: a.siteIds };
}

const goingWith = (pages: AccountPages) => visitsWith(pages.leads, pages.visits, pages.siteIds);

/** Before its leads and its site go, which lead to the visits: a purge that breaks off after that leaves no words behind. */
export const emptyAccountPages = async (pages: AccountPages): Promise<void> => emptyVisits(await goingWith(pages));

/** Once its site is gone. */
export async function forgetAccountPages(pages: AccountPages): Promise<void> {
  await dropVisits(await goingWith(pages));
  await (await import("@/lib/site-start")).dropStarts(pages.starts);
}
