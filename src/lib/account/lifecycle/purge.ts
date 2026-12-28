// BUILD §10, §11, §14 — the 30-day purge: the only deleter in this schema.
//
// "when 30 days have passed, then the account and the sign-in address it was reached at, the site,
// its pages, drafts, measurements, destination credentials and every copy ReachKit holds of the
// customer's own page content — including the passages copied from their live pages and kept as a
// draft's grounding evidence … whose retention ends here — are no longer present in ReachKit's
// stored data at all."
//
// **The purge is the only deleter of a customer's rows.** What a visitor gave the free page goes
// through `src/lib/free-page/forget.ts`, which never takes what an account came from, and no foreign key in this schema carries a cascade that could do it by accident
// — which is what makes this file's order the whole of the deletion sequence rather than one arm of
// it.
//
// **Idempotent and resumable, by order rather than by transaction.** The
// steps run children-first, so a run interrupted part-way leaves a
// consistent prefix done and the next run completes it: every step deletes
// whatever is still there and a step with nothing to delete is a no-op. A
// second run on a purged account removes nothing and reports the same
// success. That is what "resumable" costs here, and it is why no step
// depends on a previous one having run.
//
// **A row that cannot be deleted is an alert, not a warning.** It means data
// promised gone at thirty days is still present, which is the one failure in
// this file that a customer was given a date for.
//
// The schedule is not here. `src/jobs/account-maintenance.ts` ticks, and
// this module takes an explicit `now`, so no test needs a scheduler and no
// cadence is stated twice.
import { invalidateReport } from "@/lib/scan/report-cache";
import { emptyAccountPages, forgetAccountPages } from "@/lib/free-page/forget";
import { invalidateHosted } from "@/lib/publish/destinations/hosted/cache";
import { AUTH_USERS_TABLE, HOSTED_HOSTS_TABLE, lifecycleStore, type PurgeTable } from "./store";

/** Children first. Each row is one table, the column that reaches it, and
 * which set of ids fills that column — so the order is a value a reader can
 * check against the foreign keys rather than a sequence of calls to follow.
 *
 * `email_suppressions` is deliberately absent. An address-wide suppression is a person saying "do
 * not mail me", not a fact about an account; the two mechanisms never merge. Purging it would turn
 * a departure into permission to mail them again. */
const PURGE_ORDER: readonly {
  readonly table: PurgeTable;
  readonly column: string;
  readonly from: "scanIds" | "siteIds" | "userIds" | "hostedHosts" | "ownDomains" | "freeReadIds" | "pageLeadIds";
}[] = Object.freeze([
  // Tickets an earlier version of the danger zone wrote.
  { table: "danger_tickets", column: "site_id", from: "siteIds" },
  // The customer's corrections to what we read off their site — what they removed, added, reworded
  // and switched off. It carries no cascade, so this row is what removes it, and it must stand
  // before `sites` for the same reason every row here does.
  { table: "site_profile_edits", column: "site_id", from: "siteIds" },
  // Keyed by domain: the row goes, unless a free scan of the domain uses it, and then only what a paid pass read off the pages is emptied.
  { table: "site_profiles", column: "domain", from: "ownDomains" },
  // The page reads of the domain's free scans; the free report stays until its owner asks.
  { table: "fetch_facts", column: "fetch_id", from: "freeReadIds" },
  { table: "fetch_text", column: "fetch_id", from: "freeReadIds" },
  { table: "fetches", column: "id", from: "freeReadIds" },
  // The weekly verdict on each published page.
  { table: "page_verdicts", column: "site_id", from: "siteIds" },
  // How often an answer engine read each hosted page, and how many visitors an AI answer sent.
  // Counts, never a reader — but they are this customer's counts about this customer's pages, and
  // the retention the writer enforces is a ceiling on age, not a replacement for a purge.
  { table: "publication_reads", column: "site_id", from: "siteIds" },
  // Each page's weekly counts, kept 13 months, go the same way and before the pages they name.
  { table: "publication_weeks", column: "site_id", from: "siteIds" },
  // A site's weekly market changes name the pass that recorded them.
  { table: "market_changes", column: "site_id", from: "siteIds" },
  // The facts a site changed, and the pages each was corrected on.
  { table: "fact_changes", column: "site_id", from: "siteIds" },
  // The page records: what went live, where, and when it came down.
  { table: "publications", column: "site_id", from: "siteIds" },
  // The ledger-cache-raw-store in one: every byte fetched for a measurement of this customer's
  // pages. Before the pages, because a draft's calls name its row; every one of them is keyed to
  // one of this site's scans. What the re-score read off those rows (`fetch_facts`): keyed to its
  // read with no cascade, so it goes first, by the scan its read is under.
  { table: "fetch_facts", column: "scan_id", from: "scanIds" },
  // The text the grounding read off those rows (`fetch_text`), the same way.
  { table: "fetch_text", column: "scan_id", from: "scanIds" },
  { table: "fetches", column: "scan_id", from: "scanIds" },
  // The pages themselves — body and `grounded_fact` alike. A grounding passage is unchanged once
  // written; its retention ends here, and it ends because the row goes, not because a column is
  // blanked.
  { table: "drafts", column: "site_id", from: "siteIds" },
  { table: "opportunities", column: "site_id", from: "siteIds" },
  // A lead captured against one of this site's own scans.
  { table: "leads", column: "scan_id", from: "scanIds" },
  // What its owner gave for the free page. The visit itself follows its site, which names it.
  { table: "leads", column: "id", from: "pageLeadIds" },
  { table: "scans", column: "site_id", from: "siteIds" },
  // How each draft day ended and why, and when the owner was told a day had no page. No cascade, so
  // it goes here, before `sites`.
  { table: "draft_days", column: "site_id", from: "siteIds" },
  // The site's failed Settings reads, counted by the daily check; no foreign key, so it goes by value.
  { table: "ops_events", column: "site_id", from: "siteIds" },
  // Each job's invocations and CPU for the site a day; no foreign key, so it goes by value.
  { table: "job_days", column: "site_id", from: "siteIds" },
  // The site's own pages, indexed so a new page does not repeat one.
  { table: "known_content", column: "site_id", from: "siteIds" },
  // The hosted addresses, released at Search Console and at the host while the rows that name them still stand, so a failed release is retried.
  { table: HOSTED_HOSTS_TABLE, column: "hostname", from: "hostedHosts" },
  // Destination credentials.
  { table: "destinations", column: "site_id", from: "siteIds" },
  { table: "sites", column: "user_id", from: "userIds" },
  // The founder place stays counted, without the ids of who took it.
  { table: "offer_spots", column: "user_id", from: "userIds" },
  // The live sign-in link, sealed; it refers to `users` with no cascade.
  { table: "signin_links", column: "user_id", from: "userIds" },
  // The sign-in address it was reached at: the account, then the Supabase Auth user whose id it is
  // — last, because `users.id` refers to it and carries no cascade.
  { table: "users", column: "id", from: "userIds" },
  { table: AUTH_USERS_TABLE, column: "id", from: "userIds" },
]);

export class PurgeIncomplete extends Error {
  readonly table: string;
  constructor(table: string, message: string) {
    super(`src/lib/account/lifecycle: the purge could not clear ${table}: ${message}`);
    this.name = "PurgeIncomplete";
    this.table = table;
  }
}

/** Every tombstoned account whose promised date has arrived. One indexed
 *  scan on `purge_due_at`; an account with `deleted_at` and no
 *  `purge_due_at` is never returned, and is reported, because a tombstone
 *  with no promised date is a fault rather than a state. */
export async function accountsDueForPurge(now: Date): Promise<readonly string[]> {
  const read = await lifecycleStore().accountsDueForPurge(now);
  if (!read.ok) {
    throw new PurgeIncomplete("users", "the due-work query could not be read");
  }
  return read.userIds;
}

export async function purgeAccount(userId: string): Promise<{ purged: true }> {
  const store = lifecycleStore();

  const scope = await store.purgeScope(userId);
  if (!scope.ok) throw new PurgeIncomplete("sites", "the account's rows could not be read");

  const ids: Record<(typeof PURGE_ORDER)[number]["from"], readonly string[]> = {
    scanIds: scope.scope.scanIds,
    siteIds: scope.scope.siteIds,
    userIds: [userId],
    hostedHosts: scope.scope.hostedHosts,
    ownDomains: scope.scope.ownDomains,
    freeReadIds: scope.scope.freeReadIds,
    pageLeadIds: scope.scope.pages.leads.map((lead) => lead.id),
  };

  for (const step of PURGE_ORDER) {
    // A free correction or retry outside the account may name one of its scans, and would refuse the delete.
    const unlinked = step.table === "scans" ? await store.unlinkScans(scope.scope) : { ok: true as const };
    const pages = async (act: typeof forgetAccountPages) => act(scope.scope.pages).then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, message: String(error) }));
    let done = step.from === "pageLeadIds" ? await pages(emptyAccountPages) : unlinked;
    if (done.ok) done = await store.purgeStep({ table: step.table, column: step.column, values: ids[step.from] });
    if (done.ok && step.table === "sites") done = await pages(forgetAccountPages);
    if (!done.ok) {
      console.error(
        JSON.stringify({
          event: "purge_incomplete",
          table: step.table,
          because: done.message,
          promise: "REQ-079 c7 — no longer present in ReachKit's stored data at all",
        })
      );
      throw new PurgeIncomplete(step.table, done.message);
    }
    if (step.table === "scans") invalidateReport(scope.scope.domains);
  }

  // The site's cached 410s give way to the 404 of a host nobody holds.
  for (const siteId of scope.scope.siteIds) invalidateHosted({ siteId });
  console.log(JSON.stringify({ event: "account_purged", tables: PURGE_ORDER.length }));
  return { purged: true };
}

export { PURGE_ORDER };
