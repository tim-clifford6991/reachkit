// SPEC §7 — one page of a host's list of articles. A search of it is read afresh (`hosted-page/[[...slug]]/page.tsx`).
import { readerTag } from "@/lib/presentation/copy/reader";
import { livePagesForSite } from "@/lib/publish/destinations/hosted";
import { cachedAnswer, HTML } from "../../../../../cached-answer";
import { hostedHtml, verificationTag } from "../../../../../document";
import { businessOf, HeadTags } from "../../../../../hosted-page/[[...slug]]/article";
import { indexPathOf } from "../../../../../hosted-page/[[...slug]]/chrome";
import { goneDocument } from "../../../../../hosted-page/[[...slug]]/gone";
import { HostedIndex, indexPageCount, shownOn } from "../../../../../hosted-page/[[...slug]]/listing";
import { indexHead } from "../../../../../hosted-page/[[...slug]]/seo";
import { pageOf } from "../../../../../target";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

export async function GET(_request: Request, { params }: { params: Promise<{ host: string; page: string }> }): Promise<Response> {
  const { host, page: asked } = await params;
  return cachedAnswer(host, async (site) => {
    const [business, listed, verification] = await Promise.all([businessOf(site), livePagesForSite(site.siteId, site.host), verificationTag(site.siteId)]);
    const page = pageOf(asked), pageCount = indexPageCount(listed, "");
    // A page past the last one is never the last page under another address.
    if (page > pageCount) return new Response(await goneDocument(business, site.host), { status: 404, headers: HTML });
    // Each shown card states its article's read time, so the bodies of just those cards are read, at most twelve.
    const { featured, grid } = shownOn(listed, "", page), only = [...featured, ...grid].map((shown) => shown.publicationId);
    const read = only.length === 0 ? [] : await livePagesForSite(site.siteId, site.host, { withBody: true, only });
    const bodies = new Map(read.map((shown) => [shown.publicationId, shown]));
    const root = `https://${site.host}${indexPathOf(business)}`, head = indexHead({ root, business, page, pageCount });
    const html = await hostedHtml({
      lang: readerTag(),
      title: head.title,
      head: (
        <>
          <HeadTags {...head} business={business} typed={[["property", "og:type", "website"]]} />
          {verification}
        </>
      ),
      body: <HostedIndex business={business} canonical={root} pages={listed.map((each) => bodies.get(each.publicationId) ?? each)} page={page} />,
    });
    return new Response(html, { headers: HTML });
  }, { page: true });
}
