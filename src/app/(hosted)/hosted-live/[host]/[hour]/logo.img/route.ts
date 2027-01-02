// SPEC §7 — the customer's logo, on their own host, so a hosted page asks neither ReachKit's address nor the customer's
// main site for a picture. The bytes are the ones the scan kept (`site_profiles.logo_image`), served as the type sniffed
// from them; an SVG is sandboxed, so opened directly it still runs nothing.
import { readSiteLogo } from "@/lib/site-profile";
import { logoResponse } from "@/lib/site-profile/logo-response";
import { cachedAnswer } from "../../../../cached-answer";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

export async function GET(_request: Request, { params }: { params: Promise<{ host: string }> }): Promise<Response> {
  return cachedAnswer((await params).host, async (site) => {
    const logo = await readSiteLogo(site.domain);
    return logo === null ? new Response(null, { status: 404 }) : logoResponse(logo);
  });
}
