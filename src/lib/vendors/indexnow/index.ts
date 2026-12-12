// IndexNow (indexnow.org): one POST tells Bing and the other engines that take part which addresses on a host changed.
// Free, so 0¢. The key is not a secret (the protocol publishes it), so it is derived from the site's id and never stored;
// it is the same derivation as before 2026-11-16, so a key an engine cached then still validates.
import { createHash } from "node:crypto";
import type { FetchOutcome, SafeFetchOpts } from "@/lib/egress";

/** The shared endpoint, which reaches every participating engine. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
/** The key file at the root of every hosted host; a root key file covers every address on the host. */
export const INDEXNOW_KEY_PATH = "/indexnow.txt";
/** IndexNow came back on this day: a page stamped earlier was told only Google, so the weekly pass sends it once. */
export const INDEXNOW_SINCE = "2026-12-14T00:00:00.000Z";

/** The site's key: 32 hex characters, stable per site. */
export function indexNowKey(siteId: string): string {
  return createHash("sha256").update(`indexnow:${siteId}`).digest("hex").slice(0, 32);
}

/** The one request for `urlList` on `host`, as `send` makes it; `null` where it threw. Never retries. */
export function sendIndexNow(a: {
  host: string;
  siteId: string;
  urlList: readonly string[];
  send: (url: string, opts: SafeFetchOpts) => Promise<FetchOutcome>;
  opts: SafeFetchOpts;
}): Promise<FetchOutcome | null> {
  return a
    .send(INDEXNOW_ENDPOINT, {
      ...a.opts,
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: a.host, key: indexNowKey(a.siteId), keyLocation: `https://${a.host}${INDEXNOW_KEY_PATH}`, urlList: a.urlList }),
    })
    .catch(() => null);
}
