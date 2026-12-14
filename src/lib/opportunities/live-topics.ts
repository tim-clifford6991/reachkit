// SPEC §7 *Stop a live page*: each hour every live page the customer has not edited, or taken down and put back, is
// read again from its own stored row against the kind of business ranking for its search. 0¢: nothing is
// fetched and no model is asked. A page that would not be chosen today waits for a planned retarget, is kept and
// refreshed at its own address where Google measured impressions on it, is retargeted to a ready topic of its cluster,
// waits while young and unjudged, is kept and refreshed where it otherwise earns (a `working` verdict, a top-30 ranked
// keyword, an answer-engine read, or a host the weekly measurement cannot see), is merged into the live page of its
// cluster with the most impressions (its address answering 301, `merged_into`, through the move) once it is measured, or
// is otherwise withdrawn through `unpublish()` and answers 410. Of two live pages that pass and are one question (SPEC
// §6), the one with fewer Google impressions, or the newer of a measured 0–0 pair, is merged into the other once both are
// read. A page on the customer's own host has no 301 of ours: it stays live and is named in the run's report. A page is
// never corrected by a row edit alone (ADR-080).
import { AI_BLOG_ENGINES } from "@/lib/config/constants";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { canonicalUrl, googleRead, readingOf } from "@/lib/measure/page-reading";
import { liveQuestion, queryKey, shownFor, type LivePageText } from "./cluster";
import { pastRefreshFloor } from "./derive/known";
import { productsNamed, rivalNamesOf } from "./derive/topics";
import { freshTopTen, otherKindTopTen, type KindOfBusiness, type OtherKind, type TopTenRow } from "./derive/top-ten-kind";
import { isRetarget, type Opportunity } from "./types";
import type { Hold } from "@/lib/publish/take-down/standing";

/** How old an address must be before topic rules alone may retire it, where no verdict has yet judged it. */
export const RETIRE_MIN_AGE_DAYS = 90;

/** The top-30 position in the stored ranked keywords that keeps a page. */
export const RETIRE_RANKED_WITHIN = 30;

const DAY_MS = 86_400_000;

/** What says a live page is worth keeping, read from stored rows since its address went live. */
export interface LiveSignals {
  /** When the address's first live version went live. */
  firstLive: Date;
  /** When the version it serves went live. */
  publishedAt: Date;
  /** Every Monday verdict on the address's live versions. */
  verdicts: readonly string[];
  /** A stored ranked keyword shows the address within the top 30. */
  ranked: boolean;
  /** Answer-engine reads and referrals `publication_reads` counted. */
  reads: number;
}

/** One live page, with the row it was written for. */
export interface LiveTopicPage {
  draftId: string;
  /** The publication the address serves. */
  publicationId: string;
  /** On ReachKit's hosted blog, whose addresses answer 301 and 410. */
  hosted: boolean;
  liveUrl: string;
  opportunity: Opportunity;
  signals: LiveSignals;
  /** The older versions still live at the same address. A withdrawal takes
   *  them too, or the address would serve the version before. */
  olderVersions?: readonly string[];
  /** Google's figures over the reading window, or `null` where the page holds no reading: not measured is never 0. */
  google?: { impressions: number; clicks: number; googleCanonical?: string } | null;
  /** An update of the page is drafted and not yet live. */
  updating?: boolean;
  /** The live version's title, which planning's title tests read. */
  title?: string;
}

/** What a site's live pages are read against. */
export interface LiveTopicSite {
  /** The site's domain: the host the weekly measurement reads. */
  domain: string;
  business: KindOfBusiness | null;
  /** The stored top ten for a search, at most 30 days old, or `null`. */
  topTen: (query: string) => readonly TopTenRow[] | null;
  /** The site's open rows, ready or not. */
  open: readonly Opportunity[];
  pages: readonly LiveTopicPage[];
  /** Whether two live pages are one question; absent joins none. */
  joined?: (a: LiveTopicPage, b: LiveTopicPage) => boolean;
  /** The products a search names; absent names none. */
  products?: (query: string) => string;
}

export type LiveTopicFailure = { rule: "other_kind"; kind: OtherKind };

/** A reason a failing page is kept. */
export type KeepSignal = "impressions" | "working" | "ranked" | "reads" | "host_unmeasured";

export type LiveTopicVerdict =
  | { kind: "keeps" }
  /** A retarget of this page is already planned: it moves when it is written. */
  | { kind: "moving"; failure: LiveTopicFailure }
  | { kind: "retarget"; failure: LiveTopicFailure; to: Opportunity }
  /** Too young to judge on topic alone. */
  | { kind: "waits"; failure: LiveTopicFailure }
  /** Kept for what it already earns, and planned as a refresh. */
  | { kind: "refresh"; failure: LiveTopicFailure; signals: readonly KeepSignal[] }
  /** Merged into another live page, its address answering 301 there. */
  | { kind: "redirect"; failure: LiveTopicFailure; into: string; why: "replaced" | "same_search" | "closest" }
  | { kind: "withdraw"; failure: LiveTopicFailure };

/** Why the page's topic would not be chosen today, or `null` where it would. Pure. */
export function liveTopicFailure(page: LiveTopicPage, site: LiveTopicSite): LiveTopicFailure | null {
  const row = page.opportunity;
  const query = row.targetQuery ?? "";
  if (query.trim() === "") return null;
  const topTen = site.topTen(query);
  const other = topTen === null ? null : otherKindTopTen(topTen, site.business, row);
  return other === null ? null : { rule: "other_kind", kind: other };
}

/** Whether the weekly measurement reads the page's host: the site's own domain, with or without `www.`. */
export function measuredHost(liveUrl: string, domain: string): boolean {
  let host: string;
  try {
    host = new URL(liveUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  const own = registrableDomain(domain) ?? domain.toLowerCase();
  return host === own || host === `www.${own}`;
}

/** What keeps a failing page live, on what is stored. Pure. */
export function keepSignals(page: LiveTopicPage, site: Pick<LiveTopicSite, "domain">): KeepSignal[] {
  const out: KeepSignal[] = [];
  if (page.signals.verdicts.includes("working")) out.push("working");
  if (page.signals.ranked) out.push("ranked");
  if (page.signals.reads > 0) out.push("reads");
  if (!measuredHost(page.liveUrl, site.domain)) out.push("host_unmeasured");
  return out;
}

/** What happens to one live page at `now`. Pure. */
export function liveTopicVerdict(page: LiveTopicPage, site: LiveTopicSite, now: Date): LiveTopicVerdict {
  const failure = liveTopicFailure(page, site);
  if (failure === null) return { kind: "keeps" };
  // A page Google shows is never moved, merged or withdrawn, nor by a retarget already planned: it is refreshed where it stands.
  if ((page.google?.impressions ?? 0) > 0) return { kind: "refresh", failure, signals: ["impressions", ...keepSignals(page, site)] };
  if (site.open.some((row) => isRetarget(row) && row.targetRef === page.liveUrl)) return { kind: "moving", failure };
  // Merges go into the page with more impressions; a stable sort keeps today's order where none differ.
  const others = site.pages.filter((other) => other.liveUrl !== page.liveUrl).sort((a, b) => (b.google?.impressions ?? 0) - (a.google?.impressions ?? 0));
  // Not measured is not 0: such a page is never merged on it, and waits instead.
  const merge = (into: string, why: "replaced" | "same_search" | "closest"): LiveTopicVerdict => (page.google == null ? { kind: "waits", failure } : { kind: "redirect", failure, into, why });
  const cluster = page.opportunity.clusterKey;
  const to = site.open.find(
    (row) =>
      row.ready === true &&
      row.id !== page.opportunity.id &&
      (row.family === "write" || row.family === "earn") &&
      cluster !== null &&
      row.clusterKey === cluster &&
      (row.targetQuery ?? "").trim() !== ""
  );
  if (to !== undefined) {
    // One page a search: where another live page already targets it, this one is merged into that page, not made a second.
    const holder = others.find((other) => queryKey(other.opportunity.targetQuery ?? "") === queryKey(to.targetQuery ?? ""));
    return holder === undefined ? { kind: "retarget", failure, to } : merge(holder.liveUrl, "same_search");
  }
  // A page of its cluster that passes the topic rules has replaced it.
  const sameCluster = cluster === null ? [] : others.filter((other) => other.opportunity.clusterKey === cluster);
  const replacement = sameCluster.find((other) => liveTopicFailure(other, site) === null);
  if (replacement !== undefined) return merge(replacement.liveUrl, "replaced");
  const judged = page.signals.verdicts.some((verdict) => verdict !== "too_early");
  if (!judged && now.getTime() - page.signals.firstLive.getTime() < RETIRE_MIN_AGE_DAYS * DAY_MS) return { kind: "waits", failure };
  const signals = keepSignals(page, site);
  if (signals.length > 0) return { kind: "refresh", failure, signals };
  const close = sameCluster[0];
  return close === undefined ? { kind: "withdraw", failure } : merge(close.liveUrl, "closest");
}

/** Why two live twins are not merged; past `TWIN_MERGES_A_PASS` a twin waits for the next pass. */
export type TwinHeld = "twin_waits_on_reading" | "own_host" | "draft_in_review" | "names_other_products" | "one_merge_a_pass";

/** SPEC §0's volume cap on merges: a site's pages fold one 301 an hourly pass, so Google reads each move before the next. */
export const TWIN_MERGES_A_PASS = 1;

/** Of the live pages that pass the topic rules, each whose Google canonical is another of them, or that is one question
 *  with a page holding more Google impressions (then clicks, then the older address), is merged into that page once
 *  both are measured, unless a reason holds it. Pure. */
export function liveTwins(pages: readonly LiveTopicPage[], site: Pick<LiveTopicSite, "joined" | "products">): {
  merge: { page: LiveTopicPage; into: LiveTopicPage }[];
  held: { liveUrl: string; into: string; why: TwinHeld }[];
} {
  const out: ReturnType<typeof liveTwins> = { merge: [], held: [] };
  const products = (page: LiveTopicPage) => site.products?.(page.opportunity.targetQuery ?? "") ?? "";
  const decide = (page: LiveTopicPage, into: LiveTopicPage): void => {
    const why: TwinHeld | null =
      page.google == null || into.google == null ? "twin_waits_on_reading"
      : !page.hosted || !into.hosted ? "own_host"
      : page.updating === true || into.updating === true ? "draft_in_review"
      : products(page) !== products(into) ? "names_other_products"
      : null;
    if (why === null && out.merge.length < TWIN_MERGES_A_PASS) out.merge.push({ page, into });
    else if (why === null) out.held.push({ liveUrl: page.liveUrl, into: into.liveUrl, why: "one_merge_a_pass" });
    else out.held.push({ liveUrl: page.liveUrl, into: into.liveUrl, why });
  };
  const chosen = (page: LiveTopicPage) => page.google?.googleCanonical === undefined ? undefined : pages.find((other) => other !== page && canonicalUrl(other.liveUrl) === canonicalUrl(page.google!.googleCanonical!));
  // Google's own canonical names the page a twin goes into; a page Google points away from is never a survivor.
  const named = pages.filter((page) => chosen(page) !== undefined && chosen(chosen(page)!) === undefined);
  for (const page of named) decide(page, chosen(page)!);
  const rest = pages.filter((page) => !named.includes(page));
  const twins = (a: LiveTopicPage, b: LiveTopicPage) => a !== b && site.joined !== undefined && site.joined(a, b);
  const read = rest.filter((page) => page.google != null);
  read.sort((a, b) => b.google!.impressions - a.google!.impressions || b.google!.clicks - a.google!.clicks || a.signals.firstLive.getTime() - b.signals.firstLive.getTime());
  const kept: LiveTopicPage[] = [];
  for (const page of read) {
    const into = kept.find((held) => twins(held, page));
    if (into === undefined) kept.push(page);
    else decide(page, into);
  }
  for (const page of rest) {
    const twin = page.google == null ? rest.find((other) => twins(other, page)) : undefined;
    if (twin !== undefined) out.held.push({ liveUrl: page.liveUrl, into: twin.liveUrl, why: "twin_waits_on_reading" });
  }
  return out;
}

/** The survivor's absorbed searches with each merged page's own, so its next update covers them. */
export function absorbedBy(into: LiveTopicPage, merged: readonly LiveTopicPage[]): string[] {
  const own = queryKey(into.opportunity.targetQuery ?? "");
  const all = [...into.opportunity.absorbedQueries, ...merged.flatMap((page) => [page.opportunity.targetQuery ?? "", ...page.opportunity.absorbedQueries])];
  return [...new Set(all.filter((query) => query.trim() !== "" && queryKey(query) !== own))].sort();
}

export interface LiveTopicOutcome {
  checked: number;
  /** Every page that failed, with what was done or would be done, for the run's report. */
  failed: {
    liveUrl: string;
    verdict: LiveTopicVerdict["kind"];
    rule: LiveTopicFailure["rule"];
    signals?: readonly KeepSignal[];
    into?: string;
    why?: "replaced" | "same_search" | "closest";
  }[];
  withdrawn: { draftId: string; liveUrl: string; rule: LiveTopicFailure["rule"] }[];
  retargeted: { liveUrl: string; to: string }[];
  merged: { liveUrl: string; into: string }[];
  /** Live twins merged or held, with why. */
  twins: { liveUrl: string; into: string; why: "merged" | TwinHeld }[];
  refreshed: string[];
  /** Pages Google shows whose planned retarget was dismissed. */
  cancelled: string[];
  /** A page whose withdrawal, retarget or refresh did not complete: read again on the next tick. */
  stillLive: string[];
}

export interface LiveTopicDeps {
  sites: () => Promise<readonly LiveTopicSite[]>;
  /** Makes the ready row a retarget of the live page. */
  retarget: (page: LiveTopicPage, to: Opportunity, at: Date) => Promise<boolean>;
  /** Plans a refresh of the live page. */
  refresh: (page: LiveTopicPage, at: Date) => Promise<boolean>;
  /** Merges the hosted page into another, its address answering 301. */
  merge: (page: LiveTopicPage, into: LiveTopicPage, at: Date) => Promise<boolean>;
  /** Writes the survivor row's absorbed searches. */
  absorb: (into: LiveTopicPage, queries: readonly string[]) => Promise<void>;
  withdraw: (draftId: string, at: Date) => Promise<boolean>;
  /** Dismisses a planned retarget of a page Google shows. */
  cancel: (opportunityId: string) => Promise<boolean>;
  /** Dismisses the topics the withdrawn drafts were written for. */
  dismiss?: (draftIds: readonly string[]) => Promise<void>;
}

/** Every live page read again, and each that fails handled as its verdict
 *  says. A failed read changes nothing; a failed action is read again next
 *  time. `dry` acts on nothing and returns the same report. */
export async function retireOffTopicPages(a: { now: Date; deps?: LiveTopicDeps; dry?: boolean }): Promise<LiveTopicOutcome> {
  const deps = a.deps ?? (await defaultDeps());
  const sites = await deps.sites();
  const outcome: LiveTopicOutcome = { checked: 0, failed: [], withdrawn: [], retargeted: [], merged: [], twins: [], refreshed: [], cancelled: [], stillLive: [] };
  for (const site of sites) {
    const passing: LiveTopicPage[] = [];
    for (const page of site.pages) {
      outcome.checked += 1;
      const verdict = liveTopicVerdict(page, site, a.now);
      if (verdict.kind === "keeps") {
        passing.push(page);
        continue;
      }
      outcome.failed.push({
        liveUrl: page.liveUrl,
        verdict: verdict.kind,
        rule: verdict.failure.rule,
        ...(verdict.kind === "refresh" ? { signals: verdict.signals } : {}),
        ...(verdict.kind === "redirect" ? { into: verdict.into, why: verdict.why } : {}),
      });
      if (a.dry === true) continue;
      if (verdict.kind === "retarget") {
        if (await deps.retarget(page, verdict.to, a.now)) outcome.retargeted.push({ liveUrl: page.liveUrl, to: verdict.to.targetQuery ?? "" });
        else outcome.stillLive.push(page.liveUrl);
      } else if (verdict.kind === "refresh") {
        for (const row of site.open) if (isRetarget(row) && row.targetRef === page.liveUrl && (await deps.cancel(row.id))) outcome.cancelled.push(page.liveUrl);
        // §6's 30 days stand, and one planned update of a page is enough.
        const due = pastRefreshFloor(page.signals.publishedAt, a.now);
        const planned = site.open.some((row) => row.family === "improve" && row.targetRef === page.liveUrl);
        if (!due || planned) continue;
        if (await deps.refresh(page, a.now)) outcome.refreshed.push(page.liveUrl);
        else outcome.stillLive.push(page.liveUrl);
      } else if (verdict.kind === "redirect") {
        const into = site.pages.find((other) => other.liveUrl === verdict.into);
        // A 301 of ours is a hosted address's; the customer's own host keeps its page.
        if (into === undefined || !page.hosted || !into.hosted) continue;
        if (await deps.merge(page, into, a.now)) outcome.merged.push({ liveUrl: page.liveUrl, into: into.liveUrl });
        else outcome.stillLive.push(page.liveUrl);
      } else if (verdict.kind === "withdraw") {
        let down = await deps.withdraw(page.draftId, a.now);
        for (const older of page.olderVersions ?? []) down = (await deps.withdraw(older, a.now)) && down;
        if (down) outcome.withdrawn.push({ draftId: page.draftId, liveUrl: page.liveUrl, rule: verdict.failure.rule });
        else outcome.stillLive.push(page.liveUrl);
        // An off-topic page's topic is not left `queued` behind an address that is gone; the page is down either way.
        if (down && deps.dismiss !== undefined) await deps.dismiss([page.draftId, ...(page.olderVersions ?? [])]).catch((error: unknown) => {
          console.log(JSON.stringify({ event: "withdrawn_topic_dismiss_failed", draftId: page.draftId, because: String(error) }));
        });
      }
    }
    const twins = liveTwins(passing, site);
    outcome.twins.push(...twins.held, ...twins.merge.map(({ page, into }) => ({ liveUrl: page.liveUrl, into: into.liveUrl, why: "merged" as const })));
    if (a.dry === true) continue;
    const absorbed = new Map<LiveTopicPage, LiveTopicPage[]>();
    for (const { page, into } of twins.merge) {
      if (!(await deps.merge(page, into, a.now))) outcome.stillLive.push(page.liveUrl);
      else {
        outcome.merged.push({ liveUrl: page.liveUrl, into: into.liveUrl });
        absorbed.set(into, [...(absorbed.get(into) ?? []), page]);
      }
    }
    // The pages are merged either way; a survivor row not written now covers the search at its next pass.
    for (const [into, merged] of absorbed) await deps.absorb(into, absorbedBy(into, merged)).catch((error: unknown) => {
      console.log(JSON.stringify({ event: "twin_absorb_failed", draftId: into.draftId, because: String(error) }));
    });
  }
  console.log(JSON.stringify({ event: "live_topic_recheck", dry: a.dry === true, ...outcome, withdrawn: outcome.withdrawn.map((page) => ({ url: page.liveUrl, rule: page.rule })) }));
  return outcome;
}

/** A live publication as the run reads it, with its draft and the row the draft was written for. */
export interface LiveRow {
  id: string;
  draft_id: string;
  destination: string;
  live_url: string | null;
  published_at: string;
  site_id: string;
  search_reading?: unknown;
  drafts: { title?: string | null; meta?: unknown; transitions?: unknown; opportunities: unknown } | null;
}

/** One address's live versions, newest first, with the row its newest was written for. */
export interface LiveAddress {
  siteId: string;
  liveUrl: string;
  versions: readonly LiveRow[];
  opportunity: Opportunity;
}

/**
 * The addresses the run reads: each with its live versions, newest first.
 * A page the customer holds (`holdAt` of its newest version) is theirs and
 * is left out, as is a page with no row. Pure.
 */
export function liveAddressesOf(rows: readonly LiveRow[], read: (row: unknown) => Opportunity, holdAt: (newest: LiveRow) => Hold | null): LiveAddress[] {
  const byUrl = new Map<string, LiveRow[]>();
  for (const row of rows) {
    if (row.live_url === null) continue;
    byUrl.set(row.live_url, [...(byUrl.get(row.live_url) ?? []), row]);
  }
  const out: LiveAddress[] = [];
  for (const [liveUrl, held] of byUrl) {
    const versions = [...held].sort((x, y) => y.published_at.localeCompare(x.published_at));
    const newest = versions[0]!;
    const stored = newest.drafts?.opportunities;
    if (holdAt(newest) !== null || stored == null || Array.isArray(stored)) continue;
    out.push({ siteId: newest.site_id, liveUrl, versions, opportunity: read(stored) });
  }
  return out;
}

/** Whether a stored ranked keyword shows `liveUrl` within the top 30. */
export function rankedWithin(rows: readonly { url: string; position: number }[], liveUrl: string): boolean {
  const own = canonicalUrl(liveUrl);
  return rows.some((row) => row.position <= RETIRE_RANKED_WITHIN && canonicalUrl(row.url) === own);
}

/** Whether two live pages are one question: planning's tests read a live page, under the title it went live with and
 *  never its body (the hourly run stays light), against a row, so either way round. */
export function livePairs(twinOf: (page: LivePageText, o: Opportunity) => boolean): (a: LiveTopicPage, b: LiveTopicPage) => boolean {
  const text = (page: LiveTopicPage) => ({ row: page.opportunity, url: page.liveUrl, publishedAt: page.signals.publishedAt, ...(page.title === undefined ? {} : { title: page.title }) });
  const titled = (page: LiveTopicPage): Opportunity => ({ ...page.opportunity, title: page.title ?? page.opportunity.title });
  return (a, b) => twinOf(text(a), titled(b)) || twinOf(text(b), titled(a));
}

/** A draft of a page's update that is not yet live. */
const PENDING = ["generating", "in_review", "approved", "publishing"];

/** The system actor of the live rechecks. */
const RECHECK = { kind: "system", job: "content/recheck" } as const;

async function defaultDeps(): Promise<LiveTopicDeps> {
  const { publishDb } = await import("@/lib/publish/db");
  const { unpublish } = await import("@/lib/publish/attempt/unpublish");
  const { dismissTopicsOfDrafts } = await import("@/lib/publish/attempt/take-down");
  const { opportunityStore, readOpportunity, COLUMNS } = await import("./store");
  const { insertFor } = await import("./derive/persist");
  const { retargetCandidate } = await import("./retarget");
  const { refreshOfPage } = await import("./refresh");
  const { readSiteMarket } = await import("@/lib/market/infer/stored");
  return {
    async sites() {
      const db = publishDb();
      const live = await db
        .from<LiveRow>("publications")
        .select(`id, draft_id, destination, live_url, published_at, site_id, search_reading, drafts(title, meta, transitions, opportunities(${COLUMNS}))`)
        .not("published_at", "is", null)
        .is("unpublished_at", null);
      if (live.error !== null || live.data === null) throw new Error(`live-topics: reading publications: ${live.error?.message ?? "no rows"}`);
      const { holdsOf } = await import("@/lib/publish/take-down/standing");
      const { storedAddressesNow } = await import("@/lib/publish/destinations/hosted/store");
      const holds = new Map(await Promise.all([...new Set(live.data.map((row) => row.site_id))].map(async (siteId) => {
        const [now, holdAt] = await Promise.all([storedAddressesNow(siteId), holdsOf(siteId)]);
        return [siteId, (row: LiveRow) => holdAt({ meta: row.drafts?.meta, transitions: row.drafts?.transitions, url: now(row.live_url ?? "") })] as const;
      })));
      const addresses = liveAddressesOf(live.data, (row) => readOpportunity(row as Parameters<typeof readOpportunity>[0]), (row) => holds.get(row.site_id)!(row));
      const ids = addresses.flatMap((address) => address.versions.map((version) => version.id));
      const [verdicts, reads] =
        ids.length === 0
          ? [[], []]
          : await Promise.all([
              db.from<{ publication_id: string; verdict: string }>("page_verdicts").select("publication_id, verdict").in("publication_id", ids),
              db
                .from<{ publication_id: string; kind: string; hits: number }>("publication_reads")
                .select("publication_id, kind, hits")
                .in("publication_id", ids)
                .in("kind", ["answer_fetch", "referral"]).in("engine", [...AI_BLOG_ENGINES, "google"]),
            ]).then(([v, r]) => {
              if (v.error !== null || r.error !== null) throw new Error(`live-topics: reading signals: ${(v.error ?? r.error)?.message}`);
              return [v.data ?? [], r.data ?? []] as const;
            });
      const store = opportunityStore();
      const out: LiveTopicSite[] = [];
      for (const siteId of new Set(addresses.map((address) => address.siteId))) {
        const held = addresses.filter((address) => address.siteId === siteId);
        const firstLive = new Date(Math.min(...held.flatMap((address) => address.versions.map((version) => Date.parse(version.published_at)))));
        const [report, site, open, scans, profile, topTenUrls, pending] = await Promise.all([
          store.currentReport(siteId),
          readSiteMarket(siteId),
          store.openRankable(siteId),
          db
            .from<{ ranked: unknown; created_at: string }>("scans")
            .select("ranked:report->ownRankedRows, created_at")
            .eq("site_id", siteId)
            .gte("created_at", firstLive.toISOString()),
          store.profileForSite(siteId),
          store.topTens([...new Set(held.map((address) => address.opportunity.scanId))]),
          db.from<{ opportunities: { target_ref: string | null } | null }>("drafts").select("opportunities(target_ref)").eq("site_id", siteId).in("state", PENDING),
        ]);
        if (pending.error !== null) throw new Error(`live-topics: reading drafts: ${pending.error.message}`);
        const updating = new Set((pending.data ?? []).flatMap((row) => (row.opportunities?.target_ref == null ? [] : [canonicalUrl(row.opportunities.target_ref)])));
        if (scans.error !== null) throw new Error(`live-topics: reading ranked keywords: ${scans.error.message}`);
        const market = site?.stored.current ?? null, twinOf = liveQuestion({ topTens: topTenUrls, shown: shownFor(held.map((address) => ({ search: address.opportunity.targetQuery, reading: address.versions[0]!.search_reading }))), market, brandTokens: profile?.brandTokens ?? [] });
        const topTens = await store.topTenRows([...new Set(held.map((address) => address.opportunity.scanId))]);
        const pages: LiveTopicPage[] = held.map((address) => {
          const own = new Set(address.versions.map((version) => version.id));
          const since = Math.min(...address.versions.map((version) => Date.parse(version.published_at)));
          const ranked = (scans.data ?? [])
            .filter((scan) => Date.parse(scan.created_at) >= since)
            .flatMap((scan) => (Array.isArray(scan.ranked) ? (scan.ranked as { url: string; position: number }[]) : []));
          const [newest, ...older] = address.versions;
          return {
            draftId: newest!.draft_id,
            publicationId: newest!.id,
            hosted: newest!.destination === "hosted",
            liveUrl: address.liveUrl,
            opportunity: address.opportunity,
            signals: {
              firstLive: new Date(since),
              publishedAt: new Date(newest!.published_at),
              verdicts: verdicts.filter((row) => own.has(row.publication_id)).map((row) => row.verdict),
              ranked: rankedWithin(ranked, address.liveUrl),
              reads: reads.filter((row) => own.has(row.publication_id)).reduce((sum, row) => sum + row.hits, 0),
            },
            ...(older.length === 0 ? {} : { olderVersions: older.map((version) => version.draft_id) }),
            google: googleRead(readingOf(newest!.search_reading)?.google),
            updating: updating.has(canonicalUrl(address.liveUrl)),
            ...(newest!.drafts?.title == null ? {} : { title: newest!.drafts.title }),
          };
        });
        out.push({
          domain: site?.domain ?? "",
          business: market === null ? null : { kind: market.kind ?? null, serves: market.serves ?? null },
          topTen: (query) => freshTopTen(topTens.get(queryKey(query)), new Date()),
          open: open.map(readOpportunity),
          pages,
          joined: livePairs(twinOf),
          products: (query) => productsNamed(query, { market, rivals: report === null ? [] : rivalNamesOf({ report, market }).map((rival) => rival.name) }),
        });
      }
      return out;
    },
    async retarget(page, to, at) {
      const volume = to.volume;
      const candidate = retargetCandidate(
        { url: page.liveUrl, row: page.opportunity },
        { target: to.targetQuery ?? "", volume: volume === null || volume.kind === "unmeasured" ? null : volume.value, at }
      );
      const { type, family, target_ref, proposed_slug, title, effort, evidence } = insertFor(candidate);
      await opportunityStore().becomeUpdate(to.id, { type, family, target_ref, proposed_slug, title, effort, evidence });
      return true;
    },
    async refresh(page, at) {
      const outcome = await opportunityStore().insert(
        insertFor(refreshOfPage({ url: page.liveUrl, publishedAt: page.signals.publishedAt, row: page.opportunity }, "unmet", at))
      );
      return outcome.outcome === "created";
    },
    async merge(page, into, at) {
      const { moveAddress } = await import("@/lib/publish/attempt/move");
      return moveAddress({ from: page.liveUrl, to: { publicationId: into.publicationId, url: into.liveUrl }, at, by: RECHECK, merge: true });
    },
    async absorb(into, queries) {
      const written = await publishDb().from<{ id: string }>("opportunities").update({ absorbed_queries: [...queries] }).eq("id", into.opportunity.id);
      if (written.error !== null && written.error !== undefined) throw new Error(written.error.message);
    },
    async withdraw(draftId, at) {
      const result = await unpublish({ draftId, by: RECHECK, at });
      return result.ok;
    },
    dismiss: dismissTopicsOfDrafts,
    cancel: async (id) => (await opportunityStore().markDismissed(id), true),
  };
}
