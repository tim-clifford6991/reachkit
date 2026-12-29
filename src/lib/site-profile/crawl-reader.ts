// Every read the crawl makes: the network under its three bounds, and the
// ledger row each document leaves behind.
import { CACHE_WINDOWS_D, SITE_PROFILE } from "@/lib/config/constants";
import { sleep } from "@/lib/config/sleep";
import { refusalOf, type CostContext, type FetchRefusal } from "@/lib/costs";
import { crawlDelayMs, readRobots, robotsAllows } from "@/lib/egress/robots";
import { robotsTokensFor, safeFetch, type SafeFetchOpts } from "@/lib/egress/safe-fetch";
import type { FetchOutcome, RobotsPolicy } from "@/lib/egress/types";
import { siteDocumentOf, OWN_FETCH_OPTS, OWN_FETCH_SOURCE, toStoredDocument, type StoredDocument } from "@/lib/measure/own-fetch";
import { openSite } from "@/lib/site-address";

/** The two seams this module crosses. Doubled in tests; wired to the
 *  product's SSRF-safe fetcher and its robots reader everywhere else.
 *  `readRobots` is memoised per scan, so asking it per origin here costs
 *  the fetch `safeFetch` already made. */
export interface CrawlPorts {
  fetchDocument: (url: string, opts: SafeFetchOpts) => Promise<FetchOutcome>;
  readRobots: (origin: string) => Promise<RobotsPolicy | { ok: false; reason: string }>;
}

export const DEFAULT_PORTS: CrawlPorts = {
  fetchDocument: (url, opts) => safeFetch(url, opts),
  readRobots: (origin) => readRobots(origin),
};

/** The names the crawl's own `User-Agent` answers to in a `robots.txt`. */
const ROBOTS_TOKENS = robotsTokensFor(OWN_FETCH_OPTS.userAgent);

/**
 * Every network read the crawl makes, under its three bounds: the deadline
 * (enforced by aborting), the byte budget (enforced by each read's
 * `maxBytes`) and the site's own `Crawl-delay` (enforced by pacing).
 *
 * One instance per crawl. `close()` clears the deadline's timer.
 */
export class BoundedReader {
  private readonly controller = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly policies = new Map<string, Promise<RobotsPolicy | null>>();
  private held = 0;
  private delayMs = 0;
  private lastReadAt: number | null = null;

  constructor(
    private readonly ports: CrawlPorts,
    private readonly deadline: number
  ) {
    this.timer = setTimeout(() => this.controller.abort(), Math.max(0, deadline - Date.now()));
  }

  close(): void {
    clearTimeout(this.timer);
  }

  expired(): boolean {
    return this.controller.signal.aborted || Date.now() >= this.deadline;
  }

  bytesLeft(): number {
    return SITE_PROFILE.CRAWL_MAX_BYTES - this.held;
  }

  hold(bytes: number): void {
    this.held += bytes;
  }

  /** A site that asks for a delay is read one document at a time. */
  concurrency(): number {
    return this.delayMs > 0 ? 1 : SITE_PROFILE.CONCURRENCY;
  }

  /** Adopts the `Crawl-delay` the document at this address's origin asks
   *  of this reader, capped. */
  async paceBy(url: string): Promise<void> {
    const policy = await this.policyFor(url);
    if (policy === null) return;
    this.delayMs = Math.min(crawlDelayMs(policy, ROBOTS_TOKENS), SITE_PROFILE.CRAWL_DELAY_MAX_MS);
  }

  /** The sitemaps the document at this address's origin names. */
  async sitemapsOf(url: string): Promise<readonly string[]> {
    return (await this.policyFor(url))?.sitemaps ?? [];
  }

  /** Whether the site's robots.txt lets this reader fetch the address. A
   *  document that could not be read decides nothing — `safeFetch`'s own
   *  rule — so the address is allowed. */
  async allows(url: string): Promise<boolean> {
    const policy = await this.policyFor(url);
    if (policy === null) return true;
    const parsed = new URL(url);
    return robotsAllows(policy, ROBOTS_TOKENS, `${parsed.pathname}${parsed.search}`);
  }

  /** One read, held to `maxBytes` and to the deadline. Answers `"aborted"`
   *  when the deadline ended it (or came before it started), whether or not
   *  the port itself honoured the signal. */
  async read(
    url: string,
    maxBytes: number = this.bytesLeft()
  ): Promise<{ url: string; outcome: FetchOutcome | "aborted"; fetchMs: number }> {
    await this.pace();
    const began = Date.now();
    if (this.expired() || maxBytes <= 0) {
      return { url, outcome: this.expired() ? "aborted" : this.overBudget(url), fetchMs: 0 };
    }
    this.lastReadAt = began;
    const outcome = await this.untilDeadline(
      this.ports.fetchDocument(url, {
        ...OWN_FETCH_OPTS,
        maxBytes: Math.min(OWN_FETCH_OPTS.maxBytes, maxBytes),
        signal: this.controller.signal,
      })
    );
    if (outcome !== "aborted" && outcome.ok) this.hold(outcome.bytes);
    return { url, outcome, fetchMs: Date.now() - began };
  }

  private overBudget(url: string): FetchOutcome {
    return { ok: false, reason: "too_large", url, readAt: new Date() };
  }

  private async pace(): Promise<void> {
    if (this.delayMs <= 0 || this.lastReadAt === null) return;
    const wait = this.lastReadAt + this.delayMs - Date.now();
    if (wait <= 0) return;
    await this.untilDeadline(sleep(wait));
  }

  private policyFor(url: string): Promise<RobotsPolicy | null> {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      return Promise.resolve(null);
    }
    let policy = this.policies.get(origin);
    if (policy === undefined) {
      policy = this.untilDeadline(this.ports.readRobots(origin))
        .then((answer) => (answer === "aborted" || !answer.ok ? null : answer))
        .catch(() => null);
      this.policies.set(origin, policy);
    }
    return policy;
  }

  private untilDeadline<T>(work: Promise<T>): Promise<T | "aborted"> {
    const signal = this.controller.signal;
    if (signal.aborted) return Promise.resolve("aborted");
    let onAbort: () => void = () => {};
    const aborted = new Promise<"aborted">((resolve) => {
      onAbort = () => resolve("aborted");
      signal.addEventListener("abort", onAbort, { once: true });
    });
    return Promise.race([work, aborted]).finally(() => signal.removeEventListener("abort", onAbort));
  }
}

/** One own-document row, at zero cents under `OWN_FETCH_SOURCE` — the same
 * shape `measureDomain` writes, so one reader serves both. A refusal and
 * a cap-skip are both "no row", never a throw: a page that would not load
 * is a page the inventory does not claim.
 *
 * A failure is ledgered as `refusalOf`'s row, which is the shape
 * `costs/cache.ts` refuses to serve back: this key is the measurement
 * pass's own, and a crawl-time refusal must not negative-cache it for the
 * window (BUILD §6.4 — no negative cache).
 *
 * A row the ledger could not write is that page's loss and no other's: the page is left out and
 * said, and the crawl keeps the rest. */
export async function ledger(
  c: CostContext,
  url: string,
  prefetched: FetchOutcome,
  freshnessDays: number = CACHE_WINDOWS_D.own
): Promise<StoredDocument | null> {
  try {
    const result = await c.recordFetch<StoredDocument | FetchRefusal>({
      source: OWN_FETCH_SOURCE,
      cacheKey: url,
      freshnessDays,
      costCents: 0,
      // The document is already in hand: `run` hands the ledger what phase
      // one fetched. It is called only on a cache miss, which is the
      // ordinary case for a crawl (see the header).
      run: async () => (prefetched.ok ? toStoredDocument(prefetched) : refusalOf(prefetched)),
    });
    if ("skipped" in result) return null;
    return siteDocumentOf(result.payload);
  } catch (error) {
    notStored(url, error);
    return null;
  }
}

/** The page is not there. A 401, 403, 429 or 5xx refuses this reader or fails today, and says nothing of the page.
 *  `safeFetch` answers every status as a read, so the status alone is asked. */
export function isGone(outcome: FetchOutcome): boolean {
  return outcome.status === 404 || outcome.status === 410;
}

/** A first check reads the website as it stands now, not as the free page's visit left it in the cache days before. The stored
 *  copy still answers for a page the site refuses today, and for its home page, but not for a page it says is gone. */
export function asItStands(c: CostContext, homeUrl: string): CostContext {
  return {
    ...c,
    recordFetch: async (call) => {
      const read = await call.run(), status = (read as unknown as { status?: unknown } | null)?.status;
      const now = siteDocumentOf(read) !== null || (call.cacheKey !== homeUrl && (status === 404 || status === 410));
      return c.recordFetch({ ...call, ...(now ? { sameScan: true as const, freshnessDays: 0 } : {}), run: async () => read });
    },
  };
}

function notStored(url: string, error: unknown): void {
  console.log(
    JSON.stringify({ event: "site_page_not_stored", url, because: error instanceof Error ? error.message : String(error) })
  );
}

/** The home document, cache-first. The sibling of `ledger` above, and
 *  separate from it on purpose: that one ledgers a document already in
 *  hand (the crawl's batches are fetched before they are ledgered), while
 *  this one hands `recordFetch` a `run` that fetches **only on a miss** —
 *  which is what makes the ordinary path free. The key and the window are
 *  the measurement pass's own, so its stored home document is exactly what
 *  comes back. `null` where it could not be read at all. */
export async function readHome(
  c: CostContext,
  homeUrl: string,
  reader: BoundedReader
): Promise<{ url: string; html: string; fetchMs: number | null; headers: StoredDocument["headers"] | undefined; openedAt?: string } | null> {
  let fetchMs: number | null = null;
  let read: StoredDocument | FetchRefusal | null = null;
  let payload: StoredDocument | FetchRefusal | null;
  try {
    const result = await c.recordFetch<StoredDocument | FetchRefusal>({
      source: OWN_FETCH_SOURCE,
      cacheKey: homeUrl,
      freshnessDays: CACHE_WINDOWS_D.own,
      costCents: 0,
      run: async () => {
        const home = await openSite(homeUrl, async (at) => {
          const read = await reader.read(at);
          fetchMs = read.fetchMs;
          return read.outcome;
        });
        // A read the deadline ended is not a fact about the home page; the
        // refusal row is still the one shape the cache never serves back.
        const outcome: FetchOutcome =
          home.outcome === "aborted"
            ? { ok: false, reason: "timeout", url: homeUrl, readAt: new Date() }
            : home.outcome;
        // A refusal here is the measurement pass's home key: `refusalOf`'s
        // row is the shape the cache never serves back (BUILD §6.4).
        return (read = outcome.ok ? toStoredDocument(outcome, home.openedAt) : refusalOf(outcome));
      },
    });
    if ("skipped" in result) return null;
    payload = result.payload;
  } catch (error) {
    // Its row could not be written. The home document is the whole of a site's discovery, so the
    // one in hand is still read: the rest of the site does not depend on this page saving.
    notStored(homeUrl, error);
    payload = read;
  }
  const document = siteDocumentOf(payload);
  return document === null ? null : { url: document.url, html: document.html, fetchMs, headers: document.headers, ...(document.openedAt === undefined ? {} : { openedAt: document.openedAt }) };
}
