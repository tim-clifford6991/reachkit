// SPEC §7 — what every hosted page wears: the customer's header, their about card and their footer
// line.
//
// Shared by the article and the index so the two cannot draw the business
// two ways. daisyUI classes and lucide's drawings only, no client JavaScript, and no
// primary colour: the product's colour would be our branding on their page.
import type React from "react";
import { createElement } from "react";
import { hostOf } from "@/lib/host";
import { copy } from "@/lib/presentation/copy/reader";
import { pingOf } from "@/lib/publish/reads/count";
import type { HostedIdentity } from "@/lib/publish/destinations/hosted";
import type { BookKind } from "@/lib/site-profile/main-site-row";
import { SiteMark } from "@/ui/SiteMark";
import { reachable } from "@/lib/publish/destinations/hosted/home";
import { GUIDES_PATH } from "@/lib/publish/destinations/hosted/address";
import { FEED_PATH, TARGET } from "./present";

/** lucide's own drawings, inlined as its `[tag, attributes]` pairs: its `Icon`
 *  is a client module, and the 410 route renders this chrome outside React
 *  Server Components, where calling one throws. */
type GlyphNode = readonly (readonly ["path" | "rect" | "circle", Record<string, string>])[];
export const GLYPHS = {
  "arrow-up-right": [
    ["path", { d: "M7 7h10v10" }],
    ["path", { d: "M7 17 17 7" }],
  ],
  "calendar-check": [
    ["path", { d: "M8 2v3" }],
    ["path", { d: "M16 2v3" }],
    ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }],
    ["path", { d: "M3 9h18" }],
    ["path", { d: "m9 15 2 2 4-4" }],
  ],
  "clipboard-check": [
    ["rect", { width: "8", height: "4", x: "8", y: "2", rx: "1", ry: "1" }],
    ["path", { d: "M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" }],
    ["path", { d: "m9 14 2 2 4-4" }],
  ],
  "file-x": [
    ["path", { d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" }],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }],
    ["path", { d: "m14.5 12.5-5 5" }],
    ["path", { d: "m9.5 12.5 5 5" }],
  ],
  list: [
    ["path", { d: "M3 5h.01" }],
    ["path", { d: "M3 12h.01" }],
    ["path", { d: "M3 19h.01" }],
    ["path", { d: "M8 5h13" }],
    ["path", { d: "M8 12h13" }],
    ["path", { d: "M8 19h13" }],
  ],
  "map-pin": [
    ["path", { d: "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" }],
    ["circle", { cx: "12", cy: "10", r: "3" }],
  ],
  phone: [
    [
      "path",
      {
        d: "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384",
      },
    ],
  ],
  rss: [
    ["path", { d: "M4 11a9 9 0 0 1 9 9" }],
    ["path", { d: "M4 4a16 16 0 0 1 16 16" }],
    ["circle", { cx: "5", cy: "19", r: "1" }],
  ],
  search: [
    ["path", { d: "m21 21-4.34-4.34" }],
    ["circle", { cx: "11", cy: "11", r: "8" }],
  ],
} as const satisfies Record<string, GlyphNode>;

/** The attributes lucide's `Icon` writes at size 16 and stroke 1.75. */
const GLYPH_SVG = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** Decorative: every glyph here sits beside the words it stands for. */
export function Glyph({ name, size = GLYPH_SVG.width }: { name: keyof typeof GLYPHS; size?: number }): React.JSX.Element {
  return (
    <svg {...GLYPH_SVG} width={size} height={size} className={`lucide lucide-${name} flex-none`} aria-hidden="true">
      {GLYPHS[name].map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}
    </svg>
  );
}

/** Where the logo is served on the customer's own host (`../logo.img`). */
export const LOGO_PATH = "/logo.img";
/** The blog's index on the customer's own host. A plain anchor, not a
 *  `Link`: this surface ships no script, and `/` here is not the app's. */
export const INDEX_PATH = "/";
/** Where "How to reach us" stands on a homepage. */
export const REACH_ID = "reach";
/** The index's address: under the homepage where there is one. */
export const indexPathOf = (business: HostedBusiness): string => onHost(business, business.own === undefined ? INDEX_PATH : GUIDES_PATH);
/** A path of the customer's host: whole where the page is drawn off it. */
const onHost = (business: HostedBusiness, path: string): string => (business.off === undefined ? path : `https://${business.off.host}${path}`);

/** Who the page is drawn for: the identity, and their main site. */
export interface HostedBusiness extends HostedIdentity {
  /** The customer's domain, which is the address of their main site. */
  domain: string;
  /** Drawn off its own host, on the customer's draft screen: that host, and where the logo is served instead. */
  off?: { host: string; logo: string };
}

/** The main site's home: the canonical one the scan read — after its redirects, a `www.` or a
 * language path where the site has one — else the bare domain. The one address every link back to
 * the main site uses: the header button, the about card, the breadcrumb, the footer and the
 * Organization's `url`. */
export function mainSiteOf(business: HostedBusiness): string {
  return business.mainSite?.home ?? `https://${business.domain}/`;
}

/** How the footer names the main site: its host, without `www.`. */
function mainSiteName(business: HostedBusiness): string {
  return hostOf(mainSiteOf(business)) || business.domain;
}

/** The kept logo from the customer's own host, or the name's first letter on a tile in no colour of ours. */
export function Logo({ business, large = false, src = business.off?.logo ?? LOGO_PATH }: { business: HostedBusiness; large?: boolean; src?: string }): React.JSX.Element {
  return (
    <SiteMark
      domain={business.domain}
      hasLogo={business.logoType !== null}
      size={large ? 48 : 36}
      src={src}
      letter={business.name.trim()}
      accent={false}
    />
  );
}

/** `width` is the most of its row the button may take: a long name is cut
 *  with an ellipsis rather than pushing its neighbour off the row. */
function VisitButton({ business, width, ping }: { business: HostedBusiness; width: string; ping: boolean }): React.JSX.Element | null {
  // A homepage is the site itself, so there is no other to visit.
  if (business.own !== undefined) return null;
  return (
    <a href={mainSiteOf(business)} ping={ping ? pingOf("site") : undefined} className={`btn btn-sm btn-outline min-h-11 min-w-0 ${width}`}>
      <span className="truncate">{copy("hosted.visit", { site: mainSiteName(business) })}</span>
      <Glyph name="arrow-up-right" />
    </a>
  );
}

/** One of the business's own actions: its phone, a page of its main site, or where its homepage says how to reach it. */
interface Action {
  kind: "call" | "book" | "quote" | "reach";
  href: string;
  label: string;
  /** What the header writes: a phone's number alone, else the label. */
  short: string;
  glyph: keyof typeof GLYPHS;
}

/** A book page's label says what it books; a visit is named only where the
 *  business serves a place, and a reading stored before counts as a visit. */
function bookLabel(book: BookKind | undefined, local: boolean): string {
  if (book === "demo") return copy("hosted.action.book.demo");
  if (book === "call") return copy("hosted.action.book.call");
  return copy(local ? "hosted.action.book" : "hosted.action.book.online");
}

/** The number a visitor can press: the one the business saved on its homepage, else its main site's. */
export function phoneNumberOf({ own, mainSite }: HostedBusiness): string | null {
  return own === undefined ? (mainSite?.phone ?? null) : own.callable ? own.phone : null;
}

/** A number as a phone dials it: the bracketed zero after a country code is for callers inside the country. */
export const dialled = (phone: string): string => `tel:${phone.replace(/^((?:\+|00)[\d\s]+)\(0\)/, "$1").replace(/[^\d+]/g, "")}`;

/** What the business offers a reader, from what is stored and nothing else:
 *  one primary action — its phone, else its book page, else its quote page —
 *  and the others as quiet links, at most two. */
export function actionsOf(business: HostedBusiness): { primary: Action | null; quiet: Action[] } {
  const phone = phoneNumberOf(business);
  const local = (business.offer?.place ?? null) !== null;
  const pages = (business.mainSite?.actions ?? []).map(({ kind, url, book }): Action => {
    const label = kind === "quote" ? copy("hosted.action.quote") : bookLabel(book, local);
    return { kind, href: url, label, short: label, glyph: kind === "book" ? "calendar-check" : "clipboard-check" };
  });
  const all: Action[] =
    phone === null
      ? pages
      : [{ kind: "call", href: dialled(phone), label: copy("hosted.action.call", { phone }), short: phone, glyph: "phone" }, ...pages];
  return { primary: all[0] ?? null, quiet: all.slice(1, 3) };
}

function PrimaryButton({ action, text, width, ping }: { action: Action; text: string; width: string; ping: boolean }): React.JSX.Element {
  return (
    <a href={action.href} ping={ping && action.kind !== "reach" ? pingOf(action.kind) : undefined} className={`btn btn-sm border-base-content bg-base-content text-base-100 min-h-11 min-w-0 ${width}`}>
      <Glyph name={action.glyph} />
      <span className="truncate">{text}</span>
    </a>
  );
}

/** One row at every width: a button is capped so the name keeps its share, and on a phone the business's own action
 *  stands in for Visit, which the about card and the footer still carry. */
const HEADER_BUTTON = "max-w-1/2 sm:max-w-[16rem]";
const CARD_BUTTON = "max-w-full";

/** `ping`: a live article's links to the business report a click to it; the index and the 410 count none. */
export function HostedHeader({ business, ping = false }: { business: HostedBusiness; ping?: boolean }): React.JSX.Element {
  const { primary } = actionsOf(business);
  return (
    <header className="border-base-300 border-b">
      <div className="navbar mx-auto w-full max-w-5xl gap-3 px-4">
        <a href={onHost(business, INDEX_PATH)} className="text-base-content flex min-h-11 min-w-0 flex-1 items-center gap-2 font-extrabold tracking-tight">
          <Logo business={business} />
          <span className="line-clamp-2 leading-tight">{business.name}</span>
        </a>
        {primary === null ? null : <PrimaryButton action={primary} text={primary.short} width={HEADER_BUTTON} ping={ping} />}
        <VisitButton business={business} width={primary === null ? HEADER_BUTTON : `max-sm:hidden ${HEADER_BUTTON}`} ping={ping} />
      </div>
    </header>
  );
}

/** The place the adopted market stores, with its region where one is stored
 *  and the name does not already carry it; `null` where none is stored. */
export function servesOf(business: HostedBusiness): string | null {
  if (business.own !== undefined) return business.own.place ?? business.own.area;
  const place = business.offer?.place ?? null;
  if (place === null) return null;
  const region = business.offer?.region ?? null;
  const named = place.split(",").some((part) => part.trim().toLowerCase() === region?.toLowerCase());
  return region === null || named ? place : `${place}, ${region}`;
}

/** "Serves {place}." with lucide's pin, inline so it reads with the line beside it. */
function Serves({ place }: { place: string }): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Glyph name="map-pin" />
      {copy("hosted.about.serves", { place })}
    </span>
  );
}

/** The business's one line, or the `line` given for it, then the place it serves: each only where stored. */
export function BusinessLine({ business, line = business.line, className }: { business: HostedBusiness; line?: string | null; className: string }): React.JSX.Element {
  const place = servesOf(business);
  return (
    <>
      {line === null ? null : <p className={className}>{line}</p>}
      {place === null ? null : (
        <p className={className}>
          <Serves place={place} />
        </p>
      )}
    </>
  );
}

/** The compact block's question: the adopted market's category and place,
 *  else the business's name. */
function compactHeading(business: HostedBusiness): string {
  const offer = business.offer ?? null;
  if (offer === null) return copy("hosted.compact.heading.name", { publisher: business.name });
  return offer.place === null
    ? copy("hosted.compact.heading", { category: offer.category })
    : copy("hosted.compact.heading.place", { category: offer.category, place: offer.place });
}

/** The compact block: one question, the primary action and Visit, never a quiet
 *  link. Nothing where no action is stored. */
export function CompactAction({ business, ping = false }: { business: HostedBusiness; ping?: boolean }): React.JSX.Element | null {
  const { primary } = actionsOf(business);
  if (primary === null) return null;
  const heading = compactHeading(business);
  return (
    <aside className="card bg-base-200 my-8" aria-label={heading}>
      <div className="card-body flex-row flex-wrap items-center justify-between gap-3 p-5">
        <p className="text-base-content min-w-0 font-bold">{heading}</p>
        <PrimaryButton action={primary} text={primary.label} width={CARD_BUTTON} ping={ping} />
        <VisitButton business={business} width={CARD_BUTTON} ping={ping} />
      </div>
    </aside>
  );
}

/** The full block: who published the page, in one line of their own, who wrote it where a person
 * did, then the primary action, at most two quiet links and the way to their main site. */
export function AboutCard({
  business,
  author = null,
  ping = false,
}: {
  business: HostedBusiness;
  author?: { name: string; url: string | null } | null;
  ping?: boolean;
}): React.JSX.Element {
  const written = author === null ? null : copy("hosted.about.author", { author: author.name });
  const { primary, quiet: offered } = actionsOf(business);
  const own = business.own;
  const quiet: Action[] = own === undefined || !reachable(own) ? offered : [{ kind: "reach", href: onHost(business, `${INDEX_PATH}#${REACH_ID}`), label: copy("hosted.home.reach"), short: "", glyph: "map-pin" }];
  return (
    <aside className="card card-border bg-base-100 mt-10" aria-label={copy("hosted.about", { publisher: business.name })}>
      <div className="card-body flex-row flex-wrap items-center gap-4">
        <Logo business={business} large />
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-base-content font-bold">{copy("hosted.about", { publisher: business.name })}</p>
          <BusinessLine business={business} className="text-base-content/70 line-clamp-3 text-sm" />
          {written === null ? null : (
            <p className="text-base-content/70 text-sm">
              {author === null || author.url === null ? written : (
                <a href={author.url} className={`link link-hover ${TARGET}`}>
                  {written}
                </a>
              )}
            </p>
          )}
        </div>
        {primary === null ? null : <PrimaryButton action={primary} text={primary.label} width={CARD_BUTTON} ping={ping} />}
        {/* Plain links only where the main site links the page itself; `role` keeps a styled list a list in Safari. */}
        {quiet.length === 0 ? null : (
          <ul role="list" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {quiet.map(({ kind, href, label, glyph }) => (
              <li key={kind}>
                <a href={href} className={`link gap-1.5 ${TARGET}`}>
                  <Glyph name={glyph} />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        )}
        <VisitButton business={business} width={CARD_BUTTON} ping={ping} />
      </div>
    </aside>
  );
}

/** A part of the footer line after the first, set off by a dot drawn in CSS. */
const FOOTER_PART = "text-base-content/70 min-w-0 text-sm before:mr-2.5 before:content-['·']";

export function HostedFooter({ business, feed = true }: { business: HostedBusiness; feed?: boolean }): React.JSX.Element {
  return (
    <footer className="border-base-300 border-t">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-2.5 gap-y-2 px-4 py-6">
        <span className="text-base-content/70 text-sm">{copy("hosted.footer", { publisher: business.name })}</span>
        {/* A plain link back to the main site, so the two hosts read as one business. */}
        {business.own !== undefined ? null : (
          <span className={FOOTER_PART}>
            <a href={mainSiteOf(business)} className={`link font-mono break-all ${TARGET}`}>
              {mainSiteName(business)}
            </a>
          </span>
        )}
        {!feed ? null : (
          <span className={FOOTER_PART}>
            <a href={onHost(business, FEED_PATH)} className={`link link-hover gap-1.5 ${TARGET}`}>
              <Glyph name="rss" />
              {copy("hosted.footer.rss")}
            </a>
          </span>
        )}
      </div>
    </footer>
  );
}
