// SPEC §2 Logo route — a public report's logo,
// from our own origin.
//
// The report's head, the scan that becomes it, the gallery's cards and the
// landing draw each site's logo from here, never from the site itself: the
// bytes were read once, by the scan (`src/lib/site-profile/logo.ts`), and a
// visitor's browser asks ReachKit for them. `{domain}` is the mark, `{domain}/full` the full brand logo kept beside it.
// A domain whose address shows nothing — removed through
// the removal address, or never scanned — has no logo here, so a takedown
// takes the picture down with the report.
//
// Each answer, a 404 included, is rendered once and then served from the CDN with no function. It carries the report's
// tag, which every logo writer, a claimed scan and a takedown's `revalidate` clear; the hour is the ceiling for the rest.
//
// The type is the one sniffed from the bytes when they were stored. An SVG
// is served under a sandboxing policy of its own: drawn by an `<img>` it
// runs nothing anyway, and opened directly it still runs nothing.
import { hasReportOrScan, isDomainRemoved } from "@/lib/scan/removal";
import { taggedForLogo } from "@/lib/scan/report-cache";
import { readSiteLogo } from "@/lib/site-profile/store";

export const dynamic = "force-static";
/** `CACHE_CEILING_S`, as a literal because Next reads it from source. */
export const revalidate = 3600;

/** No logo is built ahead of a request; each is rendered the first time a page asks for it. */
export function generateStaticParams(): { logo: string[] }[] {
  return [];
}

const NOT_FOUND = () => new Response(null, { status: 404 });

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ logo: string[] }> },
): Promise<Response> {
  const [segment = "", kind, ...rest] = (await ctx.params).logo;
  const domain = decodeURIComponent(segment).toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(domain) || (kind !== undefined && kind !== "full") || rest.length > 0) return NOT_FOUND();
  await taggedForLogo(domain);
  // A failed read throws: an error is never cached, where a 404 would be kept.
  const [removed, served, logo] = await Promise.all([isDomainRemoved(domain), hasReportOrScan(domain), readSiteLogo(domain, kind === "full")]);
  if (removed || !served || logo === null) return NOT_FOUND();
  return new Response(new Uint8Array(logo.bytes), {
    status: 200,
    headers: {
      "Content-Type": logo.type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
