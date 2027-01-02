// SPEC §7 — the picture a link to a hosted page unfurls as: the page's title, the customer's logo
// and name, and their host. The index's is the business's name, the index's own heading and the
// business's one line.
//
// **A route, not an `opengraph-image.tsx`.** Next addresses that file under
// the route's own path — `/hosted-page/{slug}/opengraph-image` — and the
// middleware rewrites every path on a customer's host *into* `/hosted-page`,
// so the address Next would print in the head is one the customer's host
// answers 404. This is the same `next/og` renderer at an address their host
// does answer: `/share.img/{slug}`, and `/share.img` for the index.
//
// **The customer's, like the page.** No ReachKit mark, name or colour: the
// card is the base surface and the base ink, as the header is.
//
// **The logo is drawn only where Satori can draw it.** A PNG, a JPEG or a
// GIF; any other kept format draws the first-letter tile the header draws for
// a business with no logo.
//
// **One card, four shapes**: the 1200×630 a pasted link unfurls as, and `?shape=16x9`,
// `?shape=4x3` and `?shape=1x1`, which the article's structured data offers as Google's article
// markup asks and the middleware puts in this route's path. The same card at each: only the canvas
// is taller. Any other `shape` is the card's own.
import type React from "react";
import { writingLocale } from "@/lib/locale/site";
import { copyInto } from "@/lib/presentation/copy/reader";
import { token } from "@/lib/mail/shell/tokens";
import { hostedIdentity, livePagesForSite } from "@/lib/publish/destinations/hosted";
import { cutAtWord } from "@/lib/presentation/cut";
import { readSiteLogo } from "@/lib/site-profile";
import { FONT_FAMILY, Headline, drawn, fitted } from "@/app/(public)/_seo/og-card";
import { cachedAnswer } from "../../../../../../cached-answer";
import { SHARE_SHAPES, type ShareShape } from "../../../../../../hosted-page/[[...slug]]/seo";

export const dynamic = "force-static";
export const revalidate = 3600;
export const generateStaticParams = (): [] => [];

/** The formats Satori rasterises from bytes. */
const DRAWABLE: readonly string[] = ["image/png", "image/jpeg", "image/gif"];

/** The logo as a `data:` address, or `null` for the tile. */
async function logoFor(domain: string): Promise<string | null> {
  const logo = await readSiteLogo(domain);
  return logo === null || !DRAWABLE.includes(logo.type) ? null : `data:${logo.type};base64,${logo.bytes.toString("base64")}`;
}

/** The most of a title the card sets. */
const TITLE_CHARS = 110;

const cut = (text: string): string => cutAtWord(text.replace(/\s+/g, " ").trim(), TITLE_CHARS);

const PAD = 72;
const MARK = 80;
/** Decorative: the name is written beside it. */
const LOGO_ALT = "";

function Card(p: {
  size: { width: number; height: number };
  name: string;
  logo: string | null;
  title: string;
  line: string | null;
  host: string;
}): React.JSX.Element {
  const title = cut(p.title);
  // The logo row, the address and a line under the title keep the rest of the height.
  const box = { width: p.size.width - 2 * PAD, height: p.size.height - (p.line === null ? 330 : 390) };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: p.size.width,
        height: p.size.height,
        padding: PAD,
        background: token("--color-base-100"),
        color: token("--color-base-content"),
        fontFamily: FONT_FAMILY,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        {p.logo === null ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: MARK,
              height: MARK,
              borderRadius: token("--r-field"),
              background: token("--color-base-200"),
              color: token("--ink-2"),
              fontSize: 40,
              fontWeight: 800,
            }}
          >
            {p.name.trim().charAt(0).toUpperCase()}
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- Satori draws an `<img>`; there is no document to optimise for.
          <img src={p.logo} alt={LOGO_ALT} width={MARK} height={MARK} style={{ objectFit: "contain" }} />
        )}
        <div style={{ display: "flex", flex: 1, fontSize: 44, fontWeight: 800 }}>{p.name}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <Headline text={title} size={fitted(title, box, 104)} />
        {p.line === null ? null : (
          <div style={{ display: "flex", fontSize: 36, fontWeight: 600, color: token("--ink-2") }}>{cut(p.line)}</div>
        )}
      </div>

      <div style={{ display: "flex", fontSize: 36, fontWeight: 600, color: token("--ink-2"), wordBreak: "break-all" }}>{p.host}</div>
    </div>
  );
}

export async function GET(_request: Request, { params }: { params: Promise<{ host: string; shape: string; slug?: string[] }> }): Promise<Response> {
  const { host, shape, slug = [] } = await params;
  return cachedAnswer(host, async (site) => {
    const [segment] = slug;
    const [identity, logo, pages] = await Promise.all([hostedIdentity(site), logoFor(site.domain), segment === undefined ? null : livePagesForSite(site.siteId, site.host)]);
    // A picture only for a page that is live on this host: the same list the page is found in.
    const page = pages?.find((candidate) => candidate.slug === segment);
    if (segment !== undefined && page === undefined) return new Response(null, { status: 404 });
    const card = page === undefined ? { title: copyInto((await writingLocale(site.siteId)).language, "hosted.index.heading"), line: identity.line } : { title: page.title, line: null };
    const size = Object.hasOwn(SHARE_SHAPES, shape) ? SHARE_SHAPES[shape as ShareShape] : SHARE_SHAPES.wide;
    return drawn(<Card size={size} name={identity.name} logo={logo} host={site.host} {...card} />, size);
  });
}
