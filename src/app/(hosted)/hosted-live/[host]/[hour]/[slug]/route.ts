// BUILD §9 — every one-segment address on a customer's host, answered once per host and slug and then from the cache, so
// it ships no script and the middleware asks nothing. Each answer carries its host's, site's and page's tags, and every
// writer that changes what an address answers clears them (`invalidateHosted`). The middleware puts the hour in the path
// (`ceilingHour`), so a clear that never landed lasts at most to the hour's end, and the next hour's first read is fresh.
// 410 is an address that served a page and no longer does, 404 one that never did (SPEC §7 rows 220, 225); a page moved
// by a retarget answers 301 on the host that resolved, never another (#888, issue 1487).
import { cacheLife } from "next/cache";
import { HOSTED_GONE_STATUS } from "@/lib/config/constants";
import { readingIn } from "@/lib/presentation/copy/reader";
import { taggedForHosted } from "@/lib/publish/destinations/hosted";
import { appHost, hostedRead } from "../../../../resolve-host";
import { articleDocument, businessOf } from "../../../../hosted-page/[[...slug]]/article";
import { emptyDocument, goneDocument } from "../../../../hosted-page/[[...slug]]/gone";

/** The app's own host, which is no customer's and is answered without a read; every other address is rendered on its first request. */
export function generateStaticParams(): { host: string; hour: string; slug: string }[] {
  return [{ host: appHost() || "localhost", hour: "0", slug: "index" }];
}

const HTML = { "Content-Type": "text/html; charset=utf-8" };
const GONE = { status: HOSTED_GONE_STATUS, headers: { ...HTML, "X-Robots-Tag": "noindex" } };
const NOT_FOUND = { status: 404, headers: HTML };

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ host: string; hour: string; slug: string }> }
): Promise<Response> {
  const { host, slug } = await params;
  const { body, init } = await answer(host, slug);
  return new Response(body, init);
}

/** One address's answer, kept until a writer clears its tags, and at most the hour. */
async function answer(host: string, slug: string): Promise<{ body: string | null; init: ResponseInit }> {
  "use cache";
  cacheLife({ revalidate: 3600, expire: 3600 });
  const { disposition, row } = await hostedRead(host);
  // A failed read throws, here and in the renders below: the cache keeps its last good copy, where a 503 would replace it.
  if (disposition.kind === "unavailable") throw new Error("hosted read failed");
  const site = disposition.kind === "site" ? disposition : null;
  const address = site === null || row === null ? null : row.addressAt(slug);
  await taggedForHosted({ host, siteId: disposition.kind === "unknown" ? undefined : disposition.siteId, publicationId: address?.publicationId });

  // A customer whose access ended or whose account was deleted: every address on the host is gone, with nothing of theirs.
  if (disposition.kind === "gone") return { body: await emptyDocument(host), init: GONE };
  if (site === null || address === null) return { body: await emptyDocument(host), init: NOT_FOUND };
  if (address.state === "moved") return { body: null, init: { status: 301, headers: { Location: `https://${site.host}/${address.slug}` } } };
  const html = address.state === "live" ? await articleDocument(site.host, slug) : null;
  if (html !== null) return { body: html, init: { headers: HTML } };
  // A live site's address with no page now: its own short note, 410 where a page was taken down and 404 where none was.
  const note = await readingIn(async () => goneDocument(await businessOf(site), site.host));
  return { body: note, init: address.state === "retired" ? GONE : NOT_FOUND };
}
