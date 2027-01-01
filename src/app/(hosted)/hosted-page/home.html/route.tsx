// SPEC §5 — the root of a business's own domain. A route handler, as only one can answer 503: a record that cannot be read is
// never half a homepage. Never cached, so what the business saves shows on the next visit.
import { HOSTED_GONE_STATUS } from "@/lib/config/constants";
import { readingIn } from "@/lib/presentation/copy/reader";
import { livePagesForSite } from "@/lib/publish/destinations/hosted";
import { hostedVerification } from "../../document";
import { resolveHost, unavailableResponse } from "../../resolve-host";
import { businessOf } from "../[[...slug]]/article";
import { emptyDocument } from "../[[...slug]]/gone";
import { HOME_GUIDES, homeDocument } from "../[[...slug]]/home";
import type { IndexedPage } from "../[[...slug]]/listing";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const HTML = { "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8" };
const VERIFICATION = "google-site-verification";

/** The newest articles with their bodies, for their read times; none where they cannot be read, and the rest still stands. */
async function newest(siteId: string, host: string): Promise<IndexedPage[]> {
  try {
    const pages = (await livePagesForSite(siteId, host)).slice(0, HOME_GUIDES);
    if (pages.length === 0) return [];
    return await livePagesForSite(siteId, host, { withBody: true, only: pages.map((page) => page.publicationId) });
  } catch {
    return [];
  }
}

export async function GET(request: Request): Promise<Response> {
  const host = request.headers.get("host") ?? "";
  const site = await resolveHost(host);
  if (site.kind === "unavailable") return unavailableResponse();
  if (site.kind === "gone") return new Response(await emptyDocument(host), { status: HOSTED_GONE_STATUS, headers: HTML });
  // Any other host's root is its list of articles, so this page has no address there.
  if (site.kind !== "site" || site.host !== site.domain) return new Response(await emptyDocument(host), { status: 404, headers: HTML });
  return readingIn(async () => {
    try {
      const [business, pages, { verification }] = await Promise.all([businessOf(site), newest(site.siteId, site.host), hostedVerification(host)]);
      if (business.own === undefined) return unavailableResponse();
      const html = await homeDocument({
        business: { ...business, own: business.own },
        canonical: `https://${site.host}/`,
        pages,
        verification: verification?.google == null ? null : <meta name={VERIFICATION} content={String(verification.google)} />,
      });
      return new Response(html, { headers: HTML });
    } catch (error) {
      console.warn(JSON.stringify({ event: "homepage_unavailable", siteId: site.siteId, detail: String(error) }));
      return unavailableResponse();
    }
  });
}
