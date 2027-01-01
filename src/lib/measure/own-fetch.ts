// BUILD §5
// src/lib/measure/own-fetch.ts — the one shape an own-document read takes
// in the `fetches` ledger (BUILD §6.5: "one `fetches` table is ledger +
// cache + raw store"). `measureDomain` (`index.ts`) writes it through
// `recordFetch`; `readMeasuredText` (`text.ts`) reads it back. Declared
// in its own small module so neither of those two files imports the other.
//
// A stored document is the JSON-safe projection of `FetchOutcome`'s `ok` arm — `readAt` as an ISO
// string, because `jsonb` has no Date. A failed read is never stored under this shape: `index.ts`
// returns the ledger's own `FetchRefusal` row from the `run` closure on `ok: false` — never a
// `null`, which `fetches.payload`'s `not null` refused — and the cache treats a refusal as a miss
// ("an empty payload is always a miss; no negative cache", BUILD §6.4), so a timeout today never
// becomes "timeout" for the rest of the cache window.
import { OWN_DOCUMENT_MAX_BYTES } from "@/lib/config/constants";
import type { CostContext, FetchRefusal } from "@/lib/costs";
import type { SafeFetchOpts } from "@/lib/egress/safe-fetch";
import type { FetchOutcome } from "@/lib/egress/types";
import { CHALLENGE_HEADERS, notTheSiteOf } from "./challenge";

/** The `source` column value of every own-document row. One string, read
 *  by the writer and the reader; nothing else in the product ledgers under
 *  it. */
export const OWN_FETCH_SOURCE = "egress.safeFetch";

/** The options every own-document read passes to `safeFetch`: the measurement token, and the
 * customer's own documents' size cap (`OWN_DOCUMENT_MAX_BYTES`). Vendor and rival reads never pass
 * it — they keep the fetcher's 2 MB default. */
export const OWN_FETCH_OPTS = Object.freeze({
  userAgent: "reachkit-measure",
  maxBytes: OWN_DOCUMENT_MAX_BYTES,
} as const satisfies SafeFetchOpts);

export interface StoredDocument {
  url: string;
  status: number;
  html: string;
  bytes: number;
  /** ISO-8601, the `readAt` of the outcome this was projected from. */
  readAt: string;
  /** The response headers the challenge detector reads (`./challenge`), and `x-robots-tag`. Absent
   * on a row stored before it and on a rendered read. */
  headers?: Readonly<Record<string, string>>;
  /** The address asked for where the site answered on its other name alone (`openSite`): its own links stand on it. */
  openedAt?: string;
}

// A tag with a `<` or `>` inside a value is left as it is: this module's readers disagree on where such a tag ends.
const HIDDEN_FIELD_RE = /<input\s(?=[^<>]*\btype\s*=\s*["']?hidden\b)(?:[^<>"']|"[^<>"]*"|'[^<>']*')*>/gi;

/** A page as it is stored: its hidden form fields lose their names and values, which no reader uses and the database's
 *  gateway can refuse. The bare tag stays, so every reader meets the same tree and the same gaps between words. */
export function withoutHiddenFields(html: string): string {
  return html.replace(HIDDEN_FIELD_RE, "<input type=hidden>");
}

export function toStoredDocument(outcome: Extract<FetchOutcome, { ok: true }>, openedAt?: string): StoredDocument {
  const headers: Record<string, string> = {};
  for (const name of [...CHALLENGE_HEADERS, "x-robots-tag"]) {
    const value = outcome.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  return {
    url: outcome.url,
    status: outcome.status,
    // A refusing answer is kept whole: it is the evidence of whose page it is.
    html: outcome.status === 200 ? withoutHiddenFields(outcome.html) : outcome.html,
    bytes: outcome.bytes,
    readAt: outcome.readAt.toISOString(),
    headers,
    ...(openedAt === undefined ? {} : { openedAt }),
  };
}

/** Structural check over an `unknown` payload read back from `fetches` —
 *  a row written under `OWN_FETCH_SOURCE` by a different shape (none
 *  exists today) is skipped, never thrown on. */
export function isStoredDocument(payload: unknown): payload is StoredDocument {
  if (payload === null || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  return (
    typeof p.url === "string" &&
    typeof p.status === "number" &&
    typeof p.html === "string" &&
    typeof p.bytes === "number" &&
    typeof p.readAt === "string" &&
    !Number.isNaN(new Date(p.readAt).getTime())
  );
}

/** A stored row's document where it is the site's own page: `null` for a refusal, any other shape,
 * a bot-protection page served in the site's place (SPEC §2), and an error or rate-limit answer,
 * none of which a reader takes for the site. */
export function siteDocumentOf(payload: unknown): StoredDocument | null {
  return isStoredDocument(payload) && notTheSiteOf(payload) === null ? payload : null;
}

/** The `source` of a page the vendor drew in a browser for us (SPEC §6): bought only for a site
 * that serves an empty JavaScript shell, and stored as the one-row list every vendor read is. */
export const RENDERED_FETCH_SOURCE = "on_page/instant_pages";

/** The document of a rendered read's row, or `null` for a failed read. */
export function renderedDocumentOf(payload: unknown): StoredDocument | null {
  const first: unknown = Array.isArray(payload) ? payload[0] : null;
  return siteDocumentOf(first);
}

/** Whether a stored own or rendered read still holds its page: past its window the prune removes `html` and keeps the rest. */
export function holdsHtml(payload: unknown): boolean {
  const read: unknown = Array.isArray(payload) ? payload[0] : payload;
  return read !== null && typeof read === "object" && typeof (read as { html?: unknown }).html === "string";
}

type OwnRead = StoredDocument | FetchRefusal;

/** One read of the site's own page through the ledger, at zero cents. Where its row cannot be written, the page in hand is
 *  still the answer, marked `unstored`: nothing was bought, so no money goes unrecorded. Throws where nothing was read. */
export async function recordOwnPage(
  c: CostContext,
  call: { cacheKey: string; freshnessDays: number; run: () => Promise<OwnRead> }
): Promise<{ payload: OwnRead; fresh: boolean; unstored?: true } | { skipped: "cap" }> {
  let read: OwnRead | undefined;
  try {
    return await c.recordFetch<OwnRead>({ ...call, source: OWN_FETCH_SOURCE, costCents: 0, run: async () => (read = await call.run()) });
  } catch (error) {
    const because = error instanceof Error ? error.message : String(error);
    console.log(JSON.stringify({ event: read === undefined ? "site_page_unread" : "site_page_not_stored", url: call.cacheKey, because }));
    if (read === undefined) throw error;
    // Not waited for: the pass never stands still for a note.
    void tellNotStored(call.cacheKey);
    return { payload: read, fresh: true, unstored: true };
  }
}

/** In the owner's digest once an address and day. */
async function tellNotStored(url: string): Promise<void> {
  try {
    const { tellOnce, tellOwner } = await import("@/lib/mail/ops/incident");
    await tellOnce("page-not-stored", url, (event) => tellOwner("page-not-stored", [url.replace(/^https?:\/\//, "")], undefined, event));
  } catch (failure) {
    console.warn(JSON.stringify({ event: "page_not_stored_untold", url, detail: String(failure) }));
  }
}
