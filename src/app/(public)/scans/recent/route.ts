// SPEC §1 Marketing pages are static: the landing's logo band reads its slides
// here, in the browser, so `/`'s static HTML names no third party.
import { listedRecent } from "@/lib/scan/gallery";
import { LOGO_BAND } from "../../_landing/sections";

// Static, under the `gallery` tag its read carries, which every writer of a listed report clears; the hour is the ceiling.
export const dynamic = "force-static";
export const revalidate = 3600;

/** A failed read throws: the cache keeps its last good feed, where an empty one would be kept for the hour. */
export async function GET(): Promise<Response> {
  const entries = await listedRecent(LOGO_BAND.read);
  return Response.json({ entries: entries.map(({ domain, company }) => ({ domain, company })) });
}
