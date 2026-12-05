// BUILD §5
// src/lib/measure/text.ts — `readMeasuredText`: the rendered text of every
// page the engine measured for a site, read back from the `fetches` rows
// `measureDomain` ledgered (BUILD §6.5: "one `fetches` table is ledger +
// cache + raw store"). The generation engine's comparison set — without a
// second read of the customer's own server at draft time, and without a
// second copy of the text anywhere.
//
// **It fetches nothing and writes nothing.** No `safeFetch`, no vendor call,
// no payload: it reads the text kept in `fetch_text` (`text-store.ts`).
// A site that serves an empty JavaScript shell has its pages' rendered reads
// beside the shells (SPEC §6, issue 1374), marked `rendered`. The extractor
// is `prose.ts`'s `prose`: the document the measurement scored, without its
// navigation, header, footer, buttons or example widgets (SPEC §5,
// 2026-09-29, #1130), because what is read back here is what a page quotes
// as a fact about the business.
//
// The horizon is the site's own scans, plus the free scans of the same
// domain: a site with no scans returns `[]` — a legitimate empty, not an
// error. A scan whose own-document read was served from cache ledgered no
// row of its own (a cache hit spends nothing, so there is nothing to
// ledger) — the bytes it read are the row the earlier scan wrote. On the
// paying path that earlier scan is the free scan the customer ran before
// paying, which belongs to no site, so it is read by its domain: without
// it, a deep pass run inside the own-document window has no text at all,
// and a paid site grounds no fact and starts no draft.
import { SITE_PROFILE } from "@/lib/config/constants/scan";
import { dbAdmin } from "@/lib/db";
import { OWN_FETCH_SOURCE, RENDERED_FETCH_SOURCE } from "./own-fetch";
import { storedText, type FetchRead, type TextClient } from "./text-store";

export interface MeasuredText {
  url: string;
  text: string;
  /** The date the document was read — the stored outcome's own `readAt`. */
  measuredAt: Date;
  /** What the page's example and demo elements said (`prose.ts`). Never
   *  part of `text`; the facts read drops these phrases site-wide. */
  examples?: readonly string[];
  /** The questions the page itself asks (`questions.ts`). */
  questions?: readonly string[];
  /** The text is the page as a browser draws it, not as it is served (SPEC
   *  §6, issue 1374): the site serves an empty JavaScript shell. */
  rendered?: true;
}

// `fetches` is outside the generated `Database` type (the same schema gap
// `src/lib/costs/ledger.ts` names and works around); the narrow builder
// below is the cast boundary — nothing else in this file bypasses the
// generated client.
interface QueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}
interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): MinimalQueryBuilder<T>;
  eq(column: string, value: string | number): MinimalQueryBuilder<T>;
  in(column: string, values: readonly string[]): MinimalQueryBuilder<T>;
  order(column: string, options: { ascending: boolean }): MinimalQueryBuilder<T>;
  limit(count: number): MinimalQueryBuilder<T>;
  range(from: number, to: number): MinimalQueryBuilder<T>;
}
interface MinimalClient {
  from<T>(table: string): MinimalQueryBuilder<T>;
}

/** Fixed, locale-free ordering: by read date, then by URL as code units.
 *  A comparison set that comes back in a different order on a different
 *  machine is a second source of non-determinism the engine does not need. */
function compareMeasuredText(a: MeasuredText, b: MeasuredText): number {
  const byDate = a.measuredAt.getTime() - b.measuredAt.getTime();
  if (byDate !== 0) return byDate;
  return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
}

/** Which pages a read is for. `customerOnly` is every reader of facts about
 *  the business: it leaves out the pages ReachKit wrote (SPEC §5,
 *  2026-10-15, issue 1456). A measurement, a comparison or a link reads
 *  them all — our pages are on the site and are measured as its pages. */
export interface TextRead {
  customerOnly?: boolean;
}

async function customerPages(
  pages: MeasuredText[],
  read: TextRead | undefined,
  whose: { siteId: string } | { domain: string }
): Promise<MeasuredText[]> {
  if (read?.customerOnly !== true || pages.length === 0) return pages;
  const { readOurPages, withoutOurPages } = await import("@/lib/known-content/ours");
  return withoutOurPages(pages, await readOurPages(whose));
}

/** Every page measured for `siteId` as rendered text; with `newest`, only each page's newest reads (`newestText`).
 *  Indexed reads of `scans` and `fetches`; no fetch, no write. */
export async function readMeasuredText(a: { siteId: string; recent?: number; newest?: true } & TextRead): Promise<MeasuredText[]> {
  if (a.newest) return customerPages(await newestText(a.siteId), a, { siteId: a.siteId });
  const { scanIds } = await horizon(a);
  return customerPages(scanIds.length === 0 ? [] : await textOfScans(scanIds), a, { siteId: a.siteId });
}

/** The site's scans, plus the free scans of their domain, which served its cached reads. */
async function horizon(a: { siteId: string; recent?: number }): Promise<{ scanIds: string[] }> {
  const client = dbAdmin();
  const scansQuery = client.from("scans").select("id, domain").eq("site_id", a.siteId);
  // `recent` reads only the newest scans of each kind, so the read does not grow with the site's history.
  const scans = await (a.recent === undefined ? scansQuery : scansQuery.order("created_at", { ascending: false }).limit(a.recent));
  if (scans.error) {
    throw new Error(`text.ts: read from scans failed: ${scans.error.message}`);
  }
  const own = scans.data ?? [];
  if (own.length === 0) return { scanIds: [] };
  const domains = [...new Set(own.map((row) => row.domain))];
  const freeQuery = client.from("scans").select("id").eq("tier", "free").in("domain", domains);
  const free = await (a.recent === undefined ? freeQuery : freeQuery.order("created_at", { ascending: false }).limit(a.recent));
  if (free.error) {
    throw new Error(`text.ts: read from scans failed: ${free.error.message}`);
  }
  return { scanIds: [...new Set([...own.map((row) => row.id), ...(free.data ?? []).map((row) => row.id)])] };
}

/** The rows one response holds at most (PostgREST's `max_rows`): a longer listing is read page by page. */
const PAGE = 1000;
/** Reads of a page whose text is fetched at a time, and the rounds tried: the newest can be a refusal or an empty shell. */
const NEWEST_ROWS = 2, ROUNDS = 3;

/** Each page as it stands now: its newest reads with text across every scan of the site and the free scans of its
 *  domain, whichever scan last read it (a re-run inside the own-page window reads only a few pages again). The listing
 *  is payload-free, newest first, paged; the text is fetched by key for the kept rows only; `url` narrows it to one page. */
async function newestText(siteId: string, url?: string): Promise<MeasuredText[]> {
  const { scanIds } = await horizon({ siteId });
  if (scanIds.length === 0) return [];
  const client = dbAdmin() as unknown as MinimalClient;
  type Listed = FetchRead & { cache_key: string };
  const byPage = new Map<string, Listed[]>();
  for (let from = 0, more = true; more; from += PAGE) {
    const listing = client.from<Listed>("fetches").select("id, scan_id, source, cache_key").in("source", [OWN_FETCH_SOURCE, RENDERED_FETCH_SOURCE]).in("scan_id", scanIds);
    const rows = fetchRows(await (url === undefined ? listing : listing.in("cache_key", [url, url.endsWith("/") ? url.slice(0, -1) : `${url}/`])).order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, from + PAGE - 1));
    for (const row of rows) {
      const page = row.cache_key.replace(/\/+$/, "");
      byPage.set(page, [...(byPage.get(page) ?? []), row]);
    }
    more = rows.length === PAGE;
  }
  const out: MeasuredText[] = [];
  let open = [...byPage.values()];
  for (let round = 0; round < ROUNDS && open.length > 0; round++) {
    const take = (reads: readonly Listed[]) => reads.slice(round * NEWEST_ROWS, (round + 1) * NEWEST_ROWS);
    const stored = await storedText(client as unknown as TextClient, open.flatMap(take));
    out.push(...[...stored.values()].filter((text) => text !== null));
    open = open.filter((reads) => take(reads).every((row) => !stored.get(row.id)?.text));
  }
  return out.sort(compareMeasuredText);
}

/** One page's newest stored read that has text, customer pages only: the read a recorded passage is checked on. */
export async function readPageText(siteId: string, url: string): Promise<MeasuredText | null> {
  const pages = await customerPages(await newestText(siteId, url), { customerOnly: true }, { siteId });
  return pages.filter((page) => page.text !== "").at(-1) ?? null;
}

/** At most one own and one rendered read for each page a full crawl reads. */
export const LATEST_TEXT_ROWS = SITE_PROFILE.MAX_PAGES * 2;

/** The customer's pages off the site's latest scan and the latest free scan
 *  of its domain only, freshest `LATEST_TEXT_ROWS` reads: a screen that shows
 *  the facts cannot afford every payload the site ever stored. */
export async function readLatestMeasuredText(siteId: string): Promise<MeasuredText[]> {
  const client = dbAdmin();
  const own = await client.from("scans").select("id, domain").eq("site_id", siteId).order("created_at", { ascending: false }).limit(1);
  if (own.error) {
    throw new Error(`text.ts: read from scans failed: ${own.error.message}`);
  }
  const latest = own.data?.[0];
  if (latest === undefined) return [];
  const free = await client.from("scans").select("id").eq("tier", "free").eq("domain", latest.domain).order("created_at", { ascending: false }).limit(1);
  if (free.error) {
    throw new Error(`text.ts: read from scans failed: ${free.error.message}`);
  }
  const scanIds = [...new Set([latest.id, ...(free.data ?? []).map((row) => row.id)])];
  return customerPages(await textOfScans(scanIds, LATEST_TEXT_ROWS), { customerOnly: true }, { siteId });
}

/** The pages the free scans of `domain` measured (issue 787): a free report's
 *  lead has no site, so its page is grounded on the domain's own reads. */
export async function readDomainText(domain: string, read?: TextRead): Promise<MeasuredText[]> {
  const free = await dbAdmin().from("scans").select("id").eq("tier", "free").eq("domain", domain);
  if (free.error) {
    throw new Error(`text.ts: read from scans failed: ${free.error.message}`);
  }
  const scanIds = (free.data ?? []).map((row) => row.id);
  return scanIds.length === 0 ? [] : customerPages(await textOfScans(scanIds), read, { domain });
}

async function textOfScans(scanIds: readonly string[], cap?: number): Promise<MeasuredText[]> {
  const client = dbAdmin() as unknown as MinimalClient;
  const list = <T>(columns: string) => {
    const query = client.from<T>("fetches").select(columns).in("source", [OWN_FETCH_SOURCE, RENDERED_FETCH_SOURCE]).in("scan_id", scanIds);
    return cap === undefined ? query : query.order("created_at", { ascending: false }).limit(cap);
  };
  // Payload-free: the listing walks `idx_fetches_scan_id` and the text is the kept row (`text-store.ts`).
  const reads = fetchRows(await list<FetchRead>("id, scan_id, source"));
  const stored = await storedText(client as unknown as TextClient, reads);
  return [...stored.values()].filter((text) => text !== null).sort(compareMeasuredText);
}

function fetchRows<T>(result: QueryResult<T>): T[] {
  if (result.error) throw new Error(`text.ts: read from fetches failed: ${result.error.message}`);
  return result.data ?? [];
}
