// BUILD §3 — ReachKit's own `/sitemap.xml`: its indexable public routes, off the table each of them reads its `robots`
// directive from, so no report address can be listed. A customer's host never reaches it: the middleware sends that
// address to the host's own cached sitemap.
import { env } from "@/lib/config/env";
import { appSitemapDocument } from "@/app/(public)/_seo/policies";

export const dynamic = "force-static";

export function GET(): Response {
  return new Response(appSitemapDocument(env.NEXT_PUBLIC_APP_URL), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
