// SPEC §7 — the IndexNow key file at the root of the customer's own host, which each request names as `keyLocation`.
// The middleware rewrites `/indexnow.txt` here like any dotted path on a hosted host. The key is public by design.
// Any host that is not a site served now answers 404, and nothing is cached, so a host that stops serving stops at once.
import { indexNowKey } from "@/lib/vendors/indexnow";
import { resolveHost } from "../../resolve-host";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request): Promise<Response> {
  const disposition = await resolveHost(request.headers.get("host") ?? "");
  if (disposition.kind !== "site") return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(indexNowKey(disposition.siteId), { status: 200, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}
