// SPEC §1 Marketing pages are static: the browser asks here for the founder places taken since the deploy.
import { placesTaken } from "@/lib/account/offer/places";
import { OFFER_PLACES } from "@/lib/config/constants";

export const dynamic = "force-dynamic";

/** At the CDN only, with no stale copy: a taken place shows within 4 minutes. */
const KEPT_S = 240;

export async function GET(): Promise<Response> {
  const count = await placesTaken();
  // Not measured is never 0, and never kept.
  if (count === null) return Response.json({ taken: null, left: null, of: OFFER_PLACES }, { headers: { "Cache-Control": "no-store" } });
  return Response.json(count, { headers: { "Cache-Control": `public, max-age=0, s-maxage=${KEPT_S}` } });
}
