// BUILD §9 — a customer's `/sitemap.xml`: exactly this site's live pages, each at the address its page declares, off the
// one list the index and the page read (`livePagesForSite`). A site with no live page gets a valid, empty sitemap, since
// the 24-hour check reads this document for pages that are not there yet.
import { livePagesForSite } from "@/lib/publish/destinations/hosted";
import { GUIDES_PATH } from "@/lib/publish/destinations/hosted/address";
import { sitemapDocument } from "@/app/(public)/_seo/policies";
import { cachedAnswer } from "../../../../cached-answer";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

export async function GET(_request: Request, { params }: { params: Promise<{ host: string }> }): Promise<Response> {
  return cachedAnswer((await params).host, async (site) => {
    const pages = await livePagesForSite(site.siteId, site.host);
    const [newest] = pages;
    const root = `https://${site.host}`, own = site.host === site.domain;
    const listed: { url: string; at?: Date }[] = [
      // A homepage stands from its first day, whatever has been published.
      ...(own ? [{ url: `${root}/` }] : []),
      // The index only once it lists a page (SPEC §7), dated by the newest on it.
      ...(newest === undefined ? [] : [{ url: `${root}${own ? GUIDES_PATH : "/"}`, at: newest.publishedAt }]),
      ...pages.map((page) => ({ url: page.liveUrl, at: page.publishedAt })),
    ];
    return new Response(sitemapDocument(listed), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
  });
}
