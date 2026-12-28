// What every free tool reads: one public page, named by its visitor, read where its website opens through
// `safeFetch` (the scan's own guarded reader: public addresses only, robots.txt respected, a size
// and time cap). No vendor is called and nothing is stored, so a check costs nothing.
import { safeFetch } from "@/lib/egress";
import { takeLimits } from "@/lib/limits";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { openSite } from "@/lib/site-address";

/** One page as served. */
export interface SitePage {
  readonly url: string;
  readonly status: number;
  readonly html: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** The page as served, or that its site did not open or keeps our reader out: a tool may still have an answer to those. */
export type SiteRead =
  | ({ readonly ok: true } & SitePage)
  | { readonly ok: false; readonly problem: "read" | "robots"; readonly url: string };

/** No page was asked for: the address names none, or the hour's checks are used. */
export type NotRead = { readonly ok: false; readonly problem: "address" | "limit" };

/** The address a visitor typed, as one https URL, or `null` where it names
 *  no public host. A bare `example.com/page` is read as `https://`. */
export function pageAddress(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username !== "" || url.password !== "" || url.port !== "") return null;
  if (!parseDomain(url.hostname).ok) return null;
  url.hash = "";
  return url.toString();
}

/** The visitor waits: one limit for every form of the address, its robots.txt in it. */
const READ_MS = 8_000;

/** Read the page a visitor named, or for a tool about a whole website its home page, once, under the one hourly limit every tool shares. Never throws. */
export async function readPage(raw: string, requestHeaders: Pick<Headers, "get">, home = false): Promise<SiteRead | NotRead> {
  const named = pageAddress(raw);
  if (named === null) return { ok: false, problem: "address" };
  const url = home ? new URL("/", named).toString() : named;
  if (!(await takeLimits("tool_check", { network: networkKeyOf(requestHeaders) }))) {
    return { ok: false, problem: "limit" };
  }
  const opts = { timeoutMs: READ_MS, userAgent: "reachkit-measure", signal: AbortSignal.timeout(READ_MS) } as const;
  const { outcome, openedAt } = await openSite(url, (at) => safeFetch(at, opts));
  if (!outcome.ok) return { ok: false, problem: outcome.reason === "robots_disallowed" ? "robots" : "read", url: openedAt ?? url };
  if (outcome.html.trim() === "") return { ok: false, problem: "read", url };
  return { ok: true, url: outcome.url, status: outcome.status, html: outcome.html, headers: outcome.headers };
}
