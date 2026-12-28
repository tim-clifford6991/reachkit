// The owner's figures for one UTC day, each beside the average of the seven days before it. Stored rows only, 0¢.
// A figure that cannot be read is `null`, never 0, and never stops another. The test customer and test sites count in the spend
// alone, where they are named; our own site counts there and in the visits, and its work stands apart.
import { accountsRenewing, payingSitesAt } from "@/lib/account/billing";
import { priceCentsAt } from "@/lib/account/offer/launch";
import { isOwnerAlias, isOwnerEmail } from "@/lib/account/owner";
import { dayCeilingCents } from "@/lib/costs/daily";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { opsEvents } from "@/lib/ops/events";
import { outsideOf } from "@/lib/publish/ceilings";
import { dayEndingOf } from "@/lib/publish/daily/day-reason";
import { isVisit } from "@/lib/publish/reads/visits";
import { addDays, DAY_MS } from "@/lib/scan/weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";

const USUAL_DAYS = 7;
/** A page can go out this long after it was written, so its row is read from before the week. */
const WRITTEN_BEFORE_DAYS = 7;

/** The day's figure, and the average of the seven days before. */
export interface Figure { readonly day: number; readonly usual: number }
export interface Named { readonly figure: Figure; readonly who: readonly string[] }
export type LeadGot = "scan" | "scan-page" | "page" | "page-coming" | "page-failed";

export type Work = Readonly<Record<"written" | "published" | "corrected" | "failed" | "scansFinished" | "scansFailed", Figure | null>>;

export interface DayFigures {
  readonly day: string;
  readonly leads: { readonly figure: Figure; readonly who: readonly { domain: string; got: LeadGot }[] } | null;
  readonly users: Figure | null;
  readonly customers: Named | null;
  readonly cancelled: Named | null;
  readonly cardFailed: Named | null;
  /** Plans that renew, and what they come to a month at each sign-up day's price. */
  readonly paying: { readonly count: number; readonly monthEurCents: number } | null;
  /** In US cents, as the ledger and the day's limit count it. */
  readonly spend: { readonly total: Figure; readonly vendors: readonly (readonly [string, Figure])[]; readonly work: readonly (readonly [string, Figure])[]; readonly ours: readonly (readonly [string, number])[] } | null;
  readonly limitCents: number | null;
  /** The customers' pages and weekly scans, then our own sites', each by its website; `null` where the sites were not read. */
  readonly work: Work;
  readonly own: readonly { readonly domain: string; readonly work: Work }[] | null;
  /** Visits to live pages, as the customer's own screen counts them, by where they came from. */
  readonly visits: { readonly all: Figure; readonly google: Figure; readonly ai: Figure } | null;
  readonly mailsSent: Figure | null;
  readonly mailsUnsent: Figure | null;
}

type Read<T> = { data: T[]; error: null } | { data: null; error: { message: string } };

async function rows<T>(read: PromiseLike<Read<T>>): Promise<T[]> {
  const { data, error } = await read;
  if (error !== null) throw new Error(error.message);
  return data;
}

type Item = { readonly at: string | null; readonly n?: number };

const dayOf = (at: string): string => new Date(at).toISOString().slice(0, 10);

function tally(items: readonly Item[], day: string): Figure {
  const from = addDays(day, -USUAL_DAYS);
  let on = 0, before = 0;
  for (const { at, n = 1 } of items) {
    if (at === null) continue;
    const its = dayOf(at);
    if (its === day) on += n;
    else if (its >= from && its < day) before += n;
  }
  return { day: on, usual: before / USUAL_DAYS };
}

/** Every site and account, and which are our own: a test site, the test customer, or the owner's. */
async function readPeople() {
  const [sites, users] = await Promise.all([
    rows(everyRow(() => dbAdmin().from("sites").select("id, user_id, domain, is_test, connected_mail_sent_at, setup_done_mail_sent_at, hosting_end_notice_at, hosting_end_reminder_at").order("id"))),
    rows(everyRow(() => dbAdmin().from("users").select("id, email, created_at, stripe_subscription_id, stripe_customer_id, cancellation_mailed_at, winback_sent_at").order("id"))),
  ]);
  const ownerIds = new Set(users.filter((user) => isOwnerEmail(user.email)).map((user) => user.id));
  const ownUsers = new Set(users.filter((user) => isOwnerEmail(user.email) || isOwnerAlias(user.email)).map((user) => user.id));
  const isOurs = (site: (typeof sites)[number]) => site.is_test || isTestCustomer(site.domain) || ownUsers.has(site.user_id);
  const ours = new Map(sites.filter(isOurs).map((site) => [site.id, site.domain] as const));
  for (const site of sites) if (ours.has(site.id)) ownUsers.add(site.user_id);
  return {
    sites: sites.filter((site) => !ours.has(site.id)),
    users: users.filter((user) => !ownUsers.has(user.id)),
    ours,
    /** The owner's real sites, which are no test. */
    own: sites.filter((site) => !site.is_test && !isTestCustomer(site.domain) && ownerIds.has(site.user_id)),
    /** An account by its website, or that it has none yet. */
    nameOf: (userId: string | undefined) => sites.find((site) => site.user_id === userId)?.domain ?? "no website yet",
  };
}
type People = Awaited<ReturnType<typeof readPeople>>;

/** `leads` keeps no creation time: a free-page lead was made on its own visit, any other when the first thing after it was stored. */
async function readLeads(people: People) {
  const ourDomains = new Set([...people.ours.values()].map((domain) => domain?.toLowerCase()));
  const leads = await rows(everyRow(() => dbAdmin().from("leads").select("id, email, domain, first_page_state, first_page_first_attempt_at, page_delivered_at, sequence_started_at, dropped_at, scans(created_at, tier, smoke)").order("id")));
  return leads
    .filter((lead) => !isOwnerEmail(lead.email) && !isOwnerAlias(lead.email) && !isTestCustomer(lead.domain) && !ourDomains.has(lead.domain) && lead.scans?.smoke !== true)
    .map((lead) => {
      const flow = lead.scans?.tier === "first_page";
      const first = [lead.first_page_first_attempt_at, lead.page_delivered_at, lead.sequence_started_at, lead.dropped_at].flatMap((at) => (at == null ? [] : [new Date(at).toISOString()])).sort()[0];
      const coming = lead.first_page_state === "pending" || lead.first_page_state === "written";
      const got: LeadGot = !flow ? (lead.page_delivered_at === null ? "scan" : "scan-page") : lead.page_delivered_at !== null ? "page" : coming ? "page-coming" : "page-failed";
      return { domain: lead.domain, got, at: (flow ? lead.scans?.created_at : first) ?? null, mailedAt: lead.page_delivered_at };
    });
}

async function readSpend(day: string, people: People): Promise<NonNullable<DayFigures["spend"]>> {
  const spent = (
    await rows(
      everyRow(() =>
        dbAdmin().from("cost_site_day").select("day, site_id, segment, vendor, activity, estimated_cents").gte("day", addDays(day, -USUAL_DAYS)).lte("day", day)
          .order("day").order("site_id").order("segment").order("vendor").order("activity")
      )
    )
  ).map((row) => {
    const n = Number(row.estimated_cents);
    if (!Number.isFinite(n)) throw new Error("cost_site_day: not a number");
    return { ...row, at: row.day, n };
  });
  const by = (key: "vendor" | "activity") =>
    [...new Set(spent.map((row) => row[key] ?? "other"))]
      .map((name) => [name, tally(spent.filter((row) => (row[key] ?? "other") === name), day)] as const)
      .filter(([, figure]) => figure.day > 0 || figure.usual > 0)
      .sort(([, x], [, y]) => y.day - x.day || y.usual - x.usual);
  const ours = new Map<string, number>();
  for (const row of spent) {
    const segment = row.segment !== null && row.segment !== "free" ? row.segment : undefined;
    if (row.day !== day || row.n === 0 || !(row.site_id === null ? segment !== undefined : people.ours.has(row.site_id))) continue;
    const domain = row.site_id === null ? null : people.ours.get(row.site_id);
    const name = isTestCustomer(domain) ? "test customer" : (domain ?? segment ?? "test");
    ours.set(name, (ours.get(name) ?? 0) + row.n);
  }
  return { total: tally(spent, day), vendors: by("vendor"), work: by("activity"), ours: [...ours].sort(([, x], [, y]) => y - x) };
}

interface Move { from?: unknown; to?: unknown; at?: unknown }

/** When a page made one of these moves, or `null`. */
function movedAt(transitions: unknown, is: (move: Move) => boolean): string | null {
  const at = Array.isArray(transitions) ? (transitions as Move[]).filter(is).at(-1)?.at : undefined;
  return typeof at === "string" ? at : null;
}

/** Days with no page that are neither the customer's stop nor a wait for their address. */
const NOT_FAILED: ReadonlySet<string> = new Set(["stopped", "not-connected"]);

/** The figures of `day` (`YYYY-MM-DD`), one full UTC day that has ended. Never throws. */
export async function readDay(day: string): Promise<DayFigures> {
  const from = `${addDays(day, -USUAL_DAYS)}T00:00:00.000Z`;
  const end = new Date(Date.parse(`${day}T00:00:00.000Z`) + DAY_MS);
  const to = end.toISOString();
  const attempt = async <T>(what: string, read: () => T | Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      console.warn(JSON.stringify({ event: "owner_digest_unread", what, error: error instanceof Error ? error.message : "unknown" }));
      return null;
    }
  };
  /** A read another figure stands on: where it failed, that figure is unread too. */
  const need = <T>(value: T | null): T => {
    if (value === null) throw new Error("a read it needs failed");
    return value;
  };
  const figure = (items: readonly Item[]) => tally(items, day);
  const people = await attempt("people", readPeople);
  const theirs = (siteId: string | null) => !need(people).ours.has(siteId ?? "");
  const told = (what: "cancelled" | "card-failed") =>
    attempt(what, async (): Promise<Named> => {
      const { users, nameOf } = need(people);
      const events = await opsEvents("owner-digest", { read: what, since: from }, { whole: true });
      const once = [...new Map(events.map((row) => [`${dayOf(row.at)}|${row.code}`, row])).values()];
      return { figure: figure(once), who: once.filter((row) => dayOf(row.at) === day).map((row) => nameOf(users.find((user) => user.stripe_customer_id === row.code)?.id)) };
    });

  const [leads, drafts, publications, noPage, scans, mondays, tries, reads, spend, paidSites, cancelled, cardFailed] = await Promise.all([
    attempt("leads", () => readLeads(need(people))),
    attempt("drafts", () => rows(everyRow(() => dbAdmin().from("drafts").select("id, site_id, scheduled_for, transitions, told, correction:meta->correction").gte("created_at", `${addDays(day, -USUAL_DAYS - WRITTEN_BEFORE_DAYS)}T00:00:00.000Z`).order("id")))),
    attempt("publications", () => rows(everyRow(() => dbAdmin().from("publications").select("id, site_id, published_at, drafts(scheduled_for, transitions, correction:meta->correction)").eq("delivery_state", "delivered").gte("published_at", from).lt("published_at", to).order("id")))),
    attempt("draft_days", () => rows(everyRow(() => dbAdmin().from("draft_days").select("site_id, publish_date, outcome, reason, decided_at").in("outcome", ["no_page", "failed"]).gte("decided_at", from).lt("decided_at", to).order("site_id").order("publish_date")))),
    attempt("scans", () => rows(everyRow(() => dbAdmin().from("scans").select("id, site_id, status, created_at").eq("tier", "weekly").gte("created_at", from).lt("created_at", to).order("id")))),
    attempt("monday mails", () => rows(everyRow(() => dbAdmin().from("scans").select("id, site_id, digest_sent_at").gte("digest_sent_at", from).lt("digest_sent_at", to).order("id")))),
    attempt("mail tries", () => opsEvents("mail_try", { since: from }, { whole: true })),
    attempt("visits", () => rows(everyRow(() => dbAdmin().from("publication_reads").select("publication_id, day, site_id, engine, kind, hits").eq("kind", "referral").gte("day", addDays(day, -USUAL_DAYS)).lte("day", day).order("publication_id").order("day").order("engine").order("kind")))),
    attempt("spend", () => readSpend(day, need(people))),
    attempt("limit", () => payingSitesAt(new Date(end.getTime() - 1))),
    told("cancelled"),
    told("card-failed"),
  ]);

  type Mine = (siteId: string | null) => boolean;
  const workOf = async (mine: Mine): Promise<Work> => {
    const pages = () => need(drafts).filter((draft) => mine(draft.site_id));
    const live = (kind: ReturnType<typeof outsideOf>) => () => figure(need(publications).filter((row) => mine(row.site_id) && outsideOf(row.drafts ?? {}) === kind).map((row) => ({ at: row.published_at })));
    const weekly = (statuses: readonly string[]) => () => figure(need(scans).filter((scan) => mine(scan.site_id) && statuses.includes(scan.status)).map((scan) => ({ at: scan.created_at })));
    return {
      written: await attempt("written", () => figure(pages().filter((draft) => outsideOf(draft) === undefined).map((draft) => ({ at: movedAt(draft.transitions, (move) => move.from === "generating" && (move.to === "in_review" || move.to === "approved")) })))),
      published: await attempt("published", live(undefined)),
      corrected: await attempt("corrected", live("correction")),
      failed: await attempt("failed", () =>
        figure([
          ...need(noPage).filter((row) => mine(row.site_id) && !NOT_FAILED.has(dayEndingOf(row.outcome!, row.reason))).map((row) => ({ at: row.decided_at })),
          // Written, and stopped on its way out: its day says it was drafted.
          ...pages().map((draft) => ({ at: movedAt(draft.transitions, (move) => move.from !== "generating" && move.to === "needs_attention") })),
        ])
      ),
      scansFinished: await attempt("scans finished", weekly(["done", "degraded"])),
      scansFailed: await attempt("scans failed", weekly(["failed"])),
    };
  };

  return {
    day,
    leads: await attempt("new leads", () => {
      const all = need(leads);
      return { figure: figure(all), who: all.filter((lead) => lead.at !== null && dayOf(lead.at) === day).map(({ domain, got }) => ({ domain, got })) };
    }),
    users: await attempt("users", () => figure(need(people).users.map((user) => ({ at: user.created_at })))),
    customers: await attempt("customers", () => {
      const { users, nameOf } = need(people);
      const customers = users.filter((user) => user.stripe_subscription_id !== null);
      return { figure: figure(customers.map((user) => ({ at: user.created_at }))), who: customers.filter((user) => dayOf(user.created_at) === day).map((user) => nameOf(user.id)) };
    }),
    cancelled,
    cardFailed,
    paying: await attempt("paying", async () => {
      const renewing = await accountsRenewing(new Date());
      const paying = need(people).users.filter((user) => renewing.has(user.id));
      return { count: paying.length, monthEurCents: paying.reduce((sum, user) => sum + priceCentsAt(new Date(user.created_at)), 0) };
    }),
    spend,
    limitCents: paidSites === null ? null : dayCeilingCents(paidSites),
    work: await workOf(theirs),
    own: people === null ? null : await Promise.all(people.own.map(async (site) => ({ domain: site.domain ?? "no website yet", work: await workOf((siteId) => siteId === site.id) }))),
    visits: await attempt("visits by source", () => {
      const { ours, own } = need(people), kept = new Set(own.map((site) => site.id));
      const counted = need(reads).filter((row) => isVisit(row.engine) && (!ours.has(row.site_id) || kept.has(row.site_id)));
      const from = (is: (engine: string) => boolean) => figure(counted.filter((row) => is(row.engine)).map((row) => ({ at: row.day, n: row.hits })));
      return { all: from(() => true), google: from((engine) => engine === "google"), ai: from((engine) => engine !== "google" && engine !== "other") };
    }),
    mailsSent: await attempt("mails sent", () => {
      const { sites, users } = need(people);
      return figure([
        ...need(mondays).filter((scan) => theirs(scan.site_id)).map((scan) => scan.digest_sent_at),
        ...need(drafts).filter((draft) => theirs(draft.site_id)).map((draft) => { const last = draft.told as { mailed?: unknown; sentAt?: unknown } | null; return last?.mailed === true && typeof last.sentAt === "string" ? last.sentAt : null; }),
        ...sites.flatMap((site) => [site.connected_mail_sent_at, site.setup_done_mail_sent_at, site.hosting_end_notice_at, site.hosting_end_reminder_at]),
        ...users.flatMap((user) => [user.cancellation_mailed_at, user.winback_sent_at]),
        ...need(leads).map((lead) => lead.mailedAt),
      ].map((at) => ({ at })));
    }),
    // One mail tried many times is one mail; the reader's own opt-out is no failure.
    mailsUnsent: await attempt("mails unsent", () => figure([...new Map(need(tries).filter((row) => row.code !== "suppressed").map((row) => [`${dayOf(row.at)}|${row.read}`, { at: row.at }])).values()])),
  };
}
