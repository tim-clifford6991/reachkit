// SPEC §2 Logo route — a public report's logo,
// from our own origin.
//
// The report's head, the scan that becomes it, the gallery's cards and the
// landing draw each site's logo from here, never from the site itself: the
// bytes were read once, by the scan (`src/lib/site-profile/logo.ts`), and a
// visitor's browser asks ReachKit for them; `?full` asks for the full brand logo kept beside the mark.
// A domain whose address shows nothing — removed through
// the removal address, or never scanned — has no logo here, so a takedown
// takes the picture down with the report.
//
// Only the bytes are cached, under the report's tag, which every logo writer clears; the takedown list and the scans
// are read on every request beside that cache, so a removal or a scan that ends without a report needs no clear.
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

/** The stored logo, or `null`. Only the bytes are cached, and every writer of a logo clears the report's tag. The data
 *  cache keeps JSON, so they travel as base64; the hour in the key makes the first read past the ceiling a blocking miss. */
function shownLogo(domain: string, full: boolean): Promise<{ base64: string; type: string } | null> {
  return unstable_cache(
    async () => {
      const logo = await readSiteLogo(domain, full);
      return logo === null ? null : { base64: logo.bytes.toString("base64"), type: logo.type };
    },
    ["scan-logo", domain, ...(full ? ["full"] : []), String(ceilingHour())],
    { tags: [tags.report(domain)], revalidate: CACHE_CEILING_S },
  )();
}

const NOT_FOUND = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(
  request: Request,
  ctx: { params: Promise<{ domain: string }> },
): Promise<Response> {
  const domain = decodeURIComponent((await ctx.params).domain).toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(domain)) return NOT_FOUND();
  const [removed, served, logo] = await Promise.allSettled([isDomainRemoved(domain), hasReportOrScan(domain), shownLogo(domain, new URL(request.url).searchParams.has("full"))]);
  // Judged in main's order, so every status and every thrown error is main's.
  if (removed.status === "rejected") throw removed.reason;
  if (removed.value) return NOT_FOUND();
  if (served.status === "rejected") throw served.reason;
  if (!served.value) return NOT_FOUND();
  if (logo.status === "rejected") throw logo.reason;
  if (logo.value === null) return NOT_FOUND();
  return new Response(new Uint8Array(Buffer.from(logo.value.base64, "base64")), {
    status: 200,
    headers: {
      "Content-Type": logo.value.type,
      "Cache-Control": `public, max-age=${KEPT_S}, s-maxage=${KEPT_S}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
