// SPEC §1 Marketing pages are static: the browser asks here for the founder places taken, rendered once per place taken.
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { placesTaken } from "@/lib/account/offer/places";
import { OFFER_PLACES } from "@/lib/config/constants";
import { offerCached } from "@/lib/scan/report-cache";

export const dynamic = "force-static";
// `COUNT_KEPT_S`: a place taken clears the `offer` tag; this is the ceiling for a clear that never landed.
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  const count = await offerCached("places", async () => {
    const read = await placesTaken();
    if (read === null) throw new Error("places unread");
    return read;
  }).catch(() => null);
  if (count !== null) return Response.json(count);
  // Not measured is never 0. After the build it throws, so the CDN keeps its last count; the build has none to keep.
  if (process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) throw new Error("offer/spots: places unread");
  return Response.json({ taken: null, left: null, of: OFFER_PLACES });
}
