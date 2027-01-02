// SPEC §5 — the root of a business's own domain.
import { livePagesForSite } from "@/lib/publish/destinations/hosted";
import { cachedAnswer, HTML } from "../../../../cached-answer";
import { verificationTag } from "../../../../document";
import { businessOf } from "../../../../hosted-page/[[...slug]]/article";
import { emptyDocument } from "../../../../hosted-page/[[...slug]]/gone";
import { HOME_GUIDES, homeDocument } from "../../../../hosted-page/[[...slug]]/home";
import type { IndexedPage } from "../../../../hosted-page/[[...slug]]/listing";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

/** The newest articles with their bodies, for their read times. */
async function newest(siteId: string, host: string): Promise<IndexedPage[]> {
  const only = (await livePagesForSite(siteId, host)).slice(0, HOME_GUIDES).map((page) => page.publicationId);
  return only.length === 0 ? [] : livePagesForSite(siteId, host, { withBody: true, only });
}

export async function GET(_request: Request, { params }: { params: Promise<{ host: string }> }): Promise<Response> {
  const { host } = await params;
  return cachedAnswer(host, async (site) => {
    const [business, pages, verification] = await Promise.all([businessOf(site), newest(site.siteId, site.host), verificationTag(site.siteId)]);
    // Any other host's root is its list of articles, so this page has no address there.
    if (business.own === undefined) return new Response(await emptyDocument(host), { status: 404, headers: HTML });
    return new Response(await homeDocument({ business: { ...business, own: business.own }, canonical: `https://${site.host}/`, pages, verification }), { headers: HTML });
  }, { page: true });
}
