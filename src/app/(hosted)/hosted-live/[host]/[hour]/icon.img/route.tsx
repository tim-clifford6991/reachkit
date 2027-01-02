// SPEC §7 — the customer's icon, on their own host.
//
// Google picks a result's icon per host name, and a hosted page named none
// (`data:,`), so every result from a content host showed a blank mark. Each
// hosted head now names `/icon.img` (`[[...slug]]/seo.ts`), which the
// middleware rewrites here like any other path on a customer's host; the
// name carries a dot, which no page's address does.
//
// **The customer's mark, never ours**: no icon of ReachKit's on a customer's host. The kept logo
// (`site_profiles.logo_image`) where Google can show it as one — a PNG, ICO, GIF or JPEG that is a
// square of at least 48 px — served as `logo.img` serves it. Any other logo (an SVG or a WebP among
// them) and no logo draw the first-letter tile the header draws, 96 px square, so a host that serves
// a site never answers this address 404.
import { ImageResponse } from "next/og";
import { token } from "@/lib/mail/shell/tokens";
import { hostedIdentity } from "@/lib/publish/destinations/hosted";
import { iconWorthy, readSiteLogo } from "@/lib/site-profile";
import { logoResponse } from "@/lib/site-profile/logo-response";
import { cachedAnswer } from "../../../../cached-answer";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

/** The tile's size: a multiple of 48, as Google asks. */
const TILE_PX = 96;

export async function GET(_request: Request, { params }: { params: Promise<{ host: string }> }): Promise<Response> {
  return cachedAnswer((await params).host, async (site) => {
    const logo = await readSiteLogo(site.domain);
    if (logo !== null && iconWorthy(logo)) return logoResponse(logo);

    const { name } = await hostedIdentity(site);
    return new ImageResponse(
      (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: TILE_PX,
            height: TILE_PX,
            borderRadius: TILE_PX / 6,
            background: token("--color-base-200"),
            color: token("--ink-2"),
            fontSize: TILE_PX / 2,
            fontWeight: 600,
          }}
        >
          {name.trim().charAt(0).toUpperCase()}
        </div>
      ),
      { width: TILE_PX, height: TILE_PX }
    );
  });
}
