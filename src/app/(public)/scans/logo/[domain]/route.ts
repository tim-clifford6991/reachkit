// SPEC §2 Logo route — a public report's logo,
// from our own origin.
//
// The report's head, the scan that becomes it, the gallery's cards and the
// landing draw each site's logo from here, never from the site itself: the
// bytes were read once, by the scan (`src/lib/site-profile/logo.ts`), and a
// visitor's browser asks ReachKit for them. A domain whose address shows nothing — removed through
// the removal address, or never scanned — has no logo here, so a takedown
// takes the picture down with the report.
//
// The bytes and whether a scan holds the address are cached under the report's tag, which every writer of the report or
// the profile clears; the takedown list is read on every request, in front of that cache, so a removal needs no clear.
//
// The type is the one sniffed from the bytes when they were stored. An SVG
// is served under a sandboxing policy of its own: drawn by an `<img>` it
// runs nothing anyway, and opened directly it still runs nothing.
import { unstable_cache } from "next/cache";
import { hasReportOrScan, isDomainRemoved } from "@/lib/scan/removal";
import { CACHE_CEILING_S, ceilingHour, tags } from "@/lib/scan/report-cache";
import { readSiteLogo } from "@/lib/site-profile/store";

export const dynamic = "force-dynamic";

/** Four minutes in browsers and the CDN alike, no stale copy: a removed logo is gone within 5 minutes. */
const KEPT_S = 240;

/** The logo a served address shows, or `null`. The data cache keeps JSON, so the bytes travel as base64; the hour in the
 *  key makes the first read past the ceiling a blocking miss, never one stale copy. A failed read throws and is not kept. */
function shownLogo(domain: string): Promise<{ base64: string; type: string } | null> {
  return unstable_cache(
    async () => {
      const [served, logo] = await Promise.all([hasReportOrScan(domain), readSiteLogo(domain)]);
      return served && logo !== null ? { base64: logo.bytes.toString("base64"), type: logo.type } : null;
    },
    ["scan-logo", domain, String(ceilingHour())],
    { tags: [tags.report(domain)], revalidate: CACHE_CEILING_S },
  )();
}

const NOT_FOUND = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ domain: string }> },
): Promise<Response> {
  const domain = decodeURIComponent((await ctx.params).domain).toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(domain)) return NOT_FOUND();
  const [removed, logo] = await Promise.all([isDomainRemoved(domain), shownLogo(domain)]);
  if (removed || logo === null) return NOT_FOUND();
  return new Response(new Uint8Array(Buffer.from(logo.base64, "base64")), {
    status: 200,
    headers: {
      "Content-Type": logo.type,
      "Cache-Control": `public, max-age=${KEPT_S}, s-maxage=${KEPT_S}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
