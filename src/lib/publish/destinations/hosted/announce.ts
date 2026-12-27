// SPEC §7 — search engines are told about a hosted page the moment it changes: the feed's WebSub hub, and IndexNow.
// One request each per change; a move is one change. Hosted and live hosts only: the feed and the key file are ours alone.
// Never in the way: a refusal, a 429 or a network failure is logged and dropped, with no retry. Both are free, so 0¢.
// An accepted hub ping stamps `publications.announced_at` on the touched addresses; `announceUnannounced` sends once for
// live pages with no stamp, or one from before IndexNow came back.
import { safeFetch, type FetchOutcome, type SafeFetchOpts } from "@/lib/egress";
import { INDEXNOW_SINCE, sendIndexNow } from "@/lib/vendors/indexnow";
import { dbAdmin } from "@/lib/db";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { hostedHostFor } from "./hostname";

/** Google's public WebSub hub, which the feed names and each change pings. */
export const WEBSUB_HUB = "https://pubsubhubbub.appspot.com/";
/** The feed, on the customer's own host. */
export const HOSTED_FEED_PATH = "/rss.xml";

/** The ping as `safeFetch` makes it; injected so no suite pings the hub. */
export type AnnounceSend = (url: string, opts: SafeFetchOpts) => Promise<FetchOutcome>;

const SEND_OPTS = { respectRobots: false, userAgent: "reachkit-verify", timeoutMs: 8000 } as const;

function onHost(url: string, host: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.host.toLowerCase() === host ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

/** 2xx is "received"; anything else is dropped. */
function accepted(outcome: FetchOutcome | null): boolean {
  return outcome?.ok === true && outcome.status >= 200 && outcome.status < 300;
}

function statusOf(outcome: FetchOutcome | null): number | string {
  if (outcome === null) return "threw";
  return outcome.ok ? outcome.status : (outcome.status ?? outcome.reason);
}

/** Tells the WebSub hub and IndexNow that `urls` changed on the hosted host; answers whether they were sent, not whether either accepted. Never throws, never retries. */
export async function announceHosted(a: { siteId: string; urls: readonly string[]; send?: AnnounceSend; at?: Date }): Promise<boolean> {
  try {
    const live = await hostedHostFor(a.siteId);
    if (live === null || live.state !== "live" || isTestCustomer(live.hostname)) return false;
    const host = live.hostname.trim().toLowerCase();
    const changed = a.urls.map((url) => onHost(url, host)).filter((url): url is string => url !== null);
    if (changed.length === 0) return false;
    const urlList = [...new Set([...changed, `https://${host}/`])];
    const send = a.send ?? safeFetch;

    const feed = `https://${host}${HOSTED_FEED_PATH}`;
    const [hub, indexNow] = await Promise.all([
      send(WEBSUB_HUB, { ...SEND_OPTS, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ "hub.mode": "publish", "hub.url": feed }).toString() }).catch(() => null),
      sendIndexNow({ host, siteId: a.siteId, urlList, send, opts: SEND_OPTS }),
    ]);
    log(accepted(indexNow) ? "indexnow_sent" : "indexnow_dropped", { siteId: a.siteId, status: statusOf(indexNow), urls: urlList.length });
    log(accepted(hub) ? "websub_sent" : "websub_dropped", { siteId: a.siteId, status: statusOf(hub), urls: urlList.length });
    if (accepted(hub)) {
      await dbAdmin()
        .from("publications")
        .update({ announced_at: (a.at ?? new Date()).toISOString() })
        .eq("site_id", a.siteId)
        .in("live_url", urlList)
        .is("unpublished_at", null);
    }
    return true;
  } catch (error) {
    log("announce_failed", { siteId: a.siteId, message: String(error) });
    return false;
  }
}

/** `announceHosted` for the site a draft belongs to. Never throws. */
export async function announceForDraft(a: { draftId: string; urls: readonly string[]; send?: AnnounceSend }): Promise<void> {
  try {
    const { data } = await dbAdmin().from("drafts").select("site_id").eq("id", a.draftId).limit(1);
    const siteId = data?.[0]?.site_id;
    if (typeof siteId !== "string") return;
    await announceHosted({ siteId, urls: a.urls, ...(a.send === undefined ? {} : { send: a.send }) });
  } catch (error) {
    log("announce_failed", { draftId: a.draftId, message: String(error) });
  }
}

/** Sends once for every live hosted page no accepted ping has stamped since IndexNow came back. Never throws. */
export async function announceUnannounced(a: { siteId: string; send?: AnnounceSend; at?: Date }): Promise<void> {
  try {
    const { data } = await dbAdmin()
      .from("publications")
      .select("live_url, announced_at")
      .eq("site_id", a.siteId)
      .eq("destination", "hosted")
      .not("published_at", "is", null)
      .is("unpublished_at", null);
    // A pass dated before the cut-off sends only the unstamped; after it, a stamp from before IndexNow is sent once more.
    const cutoff = (a.at ?? new Date()).getTime() >= Date.parse(INDEXNOW_SINCE) ? Date.parse(INDEXNOW_SINCE) : -Infinity;
    const urls = (data ?? []).filter((row) => row.announced_at === null || Date.parse(row.announced_at) < cutoff).flatMap((row) => (typeof row.live_url === "string" ? [row.live_url] : []));
    if (urls.length === 0) return;
    await announceHosted({ siteId: a.siteId, urls, ...(a.send === undefined ? {} : { send: a.send }), ...(a.at === undefined ? {} : { at: a.at }) });
  } catch (error) {
    log("announce_failed", { siteId: a.siteId, message: String(error) });
  }
}
