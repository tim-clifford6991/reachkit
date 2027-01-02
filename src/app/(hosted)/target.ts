// BUILD §9 — where the middleware sends an address on a customer's host. Everything a visitor or a crawler asks again and
// again is a cached route that names its host in its path; a search, and an address that can name nothing, is read afresh.
import { isBareName } from "@/lib/market/homepage";
import { GUIDES_PATH } from "@/lib/publish/destinations/hosted/address";

const HOSTED_PAGE_PREFIX = "/hosted-page";
export const HOSTED_LIVE_SEGMENT = "hosted-live";

/** The documents and pictures of a host, by address. Next keeps the name `sitemap.xml` for itself, so the cached one has its own. */
const FILES: Readonly<Record<string, string>> = { "/sitemap.xml": "map.xml", "/rss.xml": "rss.xml", "/icon.img": "icon.img", "/logo.img": "logo.img" };

/** The page number as the address carries it, a whole number from 1; anything else is the first page. A number past the
 *  last page is kept, so the route can answer it 404. */
export function pageOf(raw: string | null | undefined): number {
  return raw != null && /^[1-9]\d*$/.test(raw) ? Number(raw) : 1;
}

/** `area` is the one folder the answer may come from; `slug` is set where the address can name an article. */
export function hostedTarget(a: { host: string; pathname: string; search: URLSearchParams; hour: number; verifying: boolean }): { area: string; path: string; slug?: string } {
  const { pathname, search } = a;
  // The hour is in the cached route's key, so no copy outlives it, and none is served stale past it.
  const live = (path: string): { area: string; path: string } => ({ area: `/${HOSTED_LIVE_SEGMENT}/${a.host}/${a.hour}`, path: `/${path}` });
  // On a bare name the root is the business's homepage, and its list of articles has its own address.
  const index = isBareName(a.host) ? GUIDES_PATH : "/";
  // Google checks a host's tag seconds after it is issued, so its check never reads a copy made before that.
  if ((a.verifying && pathname === "/") || (pathname === index && (search.get("q") ?? "").trim() !== "")) return { area: HOSTED_PAGE_PREFIX, path: "" };
  if (pathname === index) return live(`guides.html/${pageOf(search.get("page"))}`);
  if (pathname === "/") return live("home.html");
  const file = FILES[pathname];
  if (file !== undefined) return live(file);
  // A cached route sees no query, so the picture's shape goes in its path.
  const shared = /^\/share\.img(\/[^/]+)?$/.exec(pathname);
  if (shared !== null) return live(`share.img/${/^\w+$/.exec(search.get("shape") ?? "")?.[0] ?? "wide"}${shared[1] ?? ""}`);
  if (/^\/[^/.]+$/.test(pathname)) return { ...live(pathname.slice(1)), slug: pathname.slice(1) };
  return { area: HOSTED_PAGE_PREFIX, path: pathname };
}
