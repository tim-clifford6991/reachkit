// BUILD §9 — `GET /sitemap.xml`, exactly this site's live pages and nothing
// else.
//
// §9: a published hosted page "is listed in a sitemap". This is that
// sitemap, and its whole contract is what it may *not* contain: another
// site's page, a page in any state but live, or a ReachKit address. Every entry is a live `hosted` publication of the site
// the Host resolved to, addressed on that same Host, which is the same
// predicate and the same composition the page render reads
// (`livePagesForSite`) — so a page cannot be absent from the sitemap and
// present at its address, or the reverse, and a listed address cannot
// disagree with the canonical the page at it declares.
//
// **The index is listed with them** (SPEC §7): the root of the Host, once the site has a live page
// for it to list.
//
// **A site with no live page gets a valid, empty sitemap**, never an error and never a 404: an
// empty index is a true statement about a site that has published nothing yet, and the 24-hour
// check reads this document for pages that are not there yet.
//
// **ReachKit's own address is answered too**. BUILD §3 lists `/sitemap.xml` among the public
// routes, and this is the one route file Next will let answer that path, so the app host gets the
// sitemap of its own indexable public routes — composed under `(public)`, from the same table each
// of those routes reads its `robots` directive off, so a route cannot be listed here and told not
// to be indexed. Every other host is 404, exactly as before.
//
// **No report address, ever** (report pages are `noindex` forever and in no sitemap). Neither
// document can name one: the hosted arm emits only the live URLs of hosted publications, and the
// app arm only the `indexable` rows of `_seo/routes.ts`, where the report's is not.
//
// **Never cached**: an unpublished page leaves this document at the moment its row changes, not
// after a TTL.
import { env } from "@/lib/config/env";
import { livePagesForSite } from "@/lib/publish/destinations/hosted";
import { GUIDES_PATH } from "@/lib/publish/destinations/hosted/address";
import { appSitemapDocument } from "@/app/(public)/_seo/policies";
import { isAppHost, resolveHost, unavailableResponse } from "../resolve-host";

const XML = "application/xml; charset=utf-8";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The five characters XML reserves. A live URL is composed from a domain
 *  and a slug and should carry none of them; escaping is not a promise
 *  about the input, it is what keeps a malformed one from producing a
 *  malformed document. */
function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(request: Request): Promise<Response> {
  const host = request.headers.get("host") ?? "";

  // ReachKit's own address, before any lookup: it is not a customer, and
  // its sitemap is a fixed table rather than a query.
  if (isAppHost(host)) {
    return new Response(appSitemapDocument(env.NEXT_PUBLIC_APP_URL), {
      status: 200,
      headers: { "Cache-Control": "no-store", "Content-Type": XML },
    });
  }

  const disposition = await resolveHost(host);
  if (disposition.kind === "unavailable") return unavailableResponse();
  // A host we do not serve, or one that has stopped, lists nothing.
  if (disposition.kind !== "site") return new Response(null, { status: 404 });

  // Addressed on the Host that resolved: the same string its canonical link declares.
  const pages = await livePagesForSite(disposition.siteId, disposition.host).catch(() => null);
  // An empty sitemap would tell a crawler the pages are gone; a 503 asks it to come back.
  if (pages === null) return unavailableResponse();
  const [newest] = pages;
  // The index first (SPEC §7), dated by the newest page on it — and only for a site that has one:
  // an index that says nothing has been published is not a page to send a crawler to.
  const root = `https://${disposition.host}`, own = disposition.host === disposition.domain;
  const listed: { liveUrl: string; publishedAt?: Date }[] = [
    // A homepage stands from its first day, whatever has been published.
    ...(own ? [{ liveUrl: `${root}/` }] : []),
    ...(newest === undefined ? [] : [{ liveUrl: `${root}${own ? GUIDES_PATH : "/"}`, publishedAt: newest.publishedAt }]),
    ...pages,
  ];
  const entries = listed
    .map(
      (page) =>
        `  <url><loc>${xmlEscape(page.liveUrl)}</loc>` +
        `${page.publishedAt === undefined ? "" : `<lastmod>${page.publishedAt.toISOString()}</lastmod>`}</url>`
    )
    .join("\n");

  const document =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    (entries === "" ? "" : `${entries}\n`) +
    "</urlset>\n";

  return new Response(document, {
    status: 200,
    headers: { "Cache-Control": "no-store", "Content-Type": XML },
  });
}
