// Which address is a page of the site, and when two addresses are the same one.
import { hostOf } from "@/lib/host";
import { registrableDomain } from "@/lib/market/rivals/domains";

/** Addresses that are not pages. A crawl that fetched these would spend
 *  its budget on bytes no inventory row can be made from. */
const ASSET_EXTENSION_RE =
  /\.(?:jpe?g|png|gif|svg|webp|avif|ico|bmp|tiff?|css|js|mjs|json|xml|rss|atom|pdf|zip|gz|tar|rar|7z|mp[34]|m4[av]|wav|ogg|webm|mov|avi|woff2?|ttf|otf|eot|docx?|xlsx?|pptx?|csv|dmg|exe|apk)$/i;

/** Whether `url` stands on a host the crawl records and never reads. */
export function skipped(url: string, hosts: ReadonlySet<string> | undefined): boolean {
  return hosts?.has(hostOf(url)) === true;
}

/** An address this crawl may read: absolute, http(s), on the customer's
 *  own registrable domain, and not an asset. Anything else is `null` — a
 *  rival's site, a `mailto:`, a PDF, a `javascript:` handle. */
export function inScopeUrl(raw: string, from: string, site: string | null): string | null {
  const absolute = absoluteUrl(raw, from);
  if (absolute === null) return null;

  let parsed: URL;
  try {
    parsed = new URL(absolute);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (ASSET_EXTENSION_RE.test(parsed.pathname)) return null;
  if (site === null || registrableDomain(parsed.hostname) !== site) return null;

  parsed.hash = "";
  return parsed.toString();
}

export function absoluteUrl(raw: string, from: string): string | null {
  if (raw.startsWith("#") || /^(?:mailto|tel|javascript|data):/i.test(raw)) return null;
  try {
    return new URL(raw, from).toString();
  } catch {
    return null;
  }
}

/** Query parameters that track a click and never address a page. */
const TRACKING_PARAM_RE = /^(?:utm_.*|gclid|fbclid|msclkid)$/i;

/** A longer address is nobody's page, and has no key. */
const ADDRESS_MAX = 2_000;

/** The identity two addresses share when they are the same address: scheme and host lower-cased by
 * the URL parser, no fragment, no trailing slash below the root, and the query without its
 * tracking parameters, sorted. The query stays here because `/product?id=1` and `/product?id=2`
 * may be two pages — whether they are is the document's own canonical to say (`aliasOf`); the
 * tracking parameters go because they never address a page. */
export function dedupeKey(url: string): string | null {
  if (url.length > ADDRESS_MAX) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const { pathname } = parsed;
  let end = pathname.length;
  while (end > 0 && pathname[end - 1] === "/") end--;
  const path = pathname.slice(0, end);
  const kept = new URLSearchParams([...parsed.searchParams].filter(([name]) => !TRACKING_PARAM_RE.test(name)));
  kept.sort();
  const query = kept.toString();
  return `${parsed.protocol}//${parsed.host}${path === "" ? "/" : path}${query === "" ? "" : `?${query}`}`;
}

/** The address with its query removed, as an identity — `null` for an
 *  address that carries no query once its tracking parameters are gone. */
export function withoutQuery(url: string): string | null {
  const key = dedupeKey(url);
  if (key === null) return null;
  const at = key.indexOf("?");
  return at === -1 ? null : key.slice(0, at);
}

/** `dedupeKey` whatever scheme or `www.` label the address was written with:
 *  a canonical that says `http://www.` on a page served at `https://` names
 *  that same page. */
export function bareAddress(url: string): string | null {
  return dedupeKey(url)?.replace(/^https?:\/\/(?:www\.)?/, "") ?? null;
}

/** Two addresses of one page, by `bareAddress`. */
export function sameAddress(a: string, b: string): boolean {
  const left = bareAddress(a);
  return left !== null && left === bareAddress(b);
}
