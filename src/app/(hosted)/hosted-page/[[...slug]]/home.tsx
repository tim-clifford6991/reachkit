// SPEC §5 — the homepage of a business with no website: one template for every kind, drawn from what it saved on Your Business.
// What the business left empty is not drawn. No script, no header over the page's own heading, and nothing that names ReachKit.
import type React from "react";
import type { BusinessKind } from "@/lib/market/kinds";
import type { CopyKey } from "@/lib/presentation/copy";
import { copy, readerTag } from "@/lib/presentation/copy/reader";
import { GUIDES_PATH } from "@/lib/publish/destinations/hosted/address";
import { reachable, type OwnPage } from "@/lib/publish/destinations/hosted/home";
import { Surface } from "@/ui/layout";
import { hostedHtml } from "../../document";
import { faqSchema, HeadTags } from "./article";
import { dialled, Glyph, HostedFooter, Logo, REACH_ID, type HostedBusiness } from "./chrome";
import { GuideCards, type IndexedPage } from "./listing";
import { homeSchema, homeTitle, indexDescription, shareImageUrl } from "./seo";

/** How many of the newest articles the homepage shows. */
export const HOME_GUIDES = 3;

/** A business whose record was read: what its homepage needs, where an article can do without. */
export type HomeBusiness = HostedBusiness & { own: OwnPage };

const OFFER_COPY: Partial<Record<BusinessKind, CopyKey>> = {
  shop: "hosted.home.offer.shop",
  hospitality: "hosted.home.offer.hospitality",
  "local-service": "hosted.home.offer.service",
  "professional-services": "hosted.home.offer.service",
};

const HEADING = "mb-4 text-xl font-bold tracking-tight";
const BUTTON = "btn h-auto min-h-12 w-full py-2 whitespace-normal wrap-anywhere";
const FILLED = "border-base-content bg-base-content text-base-100";
const GOOGLE_MAPS = "https://www.google.com/maps/dir/?api=1&destination=";

/** The business's colour under black or white text, whichever stands out more: one of the two always passes 4.5:1. */
function filledIn(colour: string): React.CSSProperties {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(colour.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  return { backgroundColor: colour, borderColor: colour, color: 1.05 / light > light / 0.05 ? "#ffffff" : "#000000" };
}

function Said({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-base-content/70 text-sm font-semibold">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

/** The buttons first, so a phone shows them without a scroll; then how and when to find the business, as it wrote it. */
function Reach({ own }: { own: OwnPage }): React.JSX.Element {
  const buttons = [
    ...(own.phone === null || !own.callable ? [] : [{ href: dialled(own.phone), glyph: "phone" as const, text: copy("hosted.action.call", { phone: own.phone }) }]),
    ...(own.address === null ? [] : [{ href: `${GOOGLE_MAPS}${encodeURIComponent(own.address)}`, glyph: "map-pin" as const, text: copy("hosted.action.directions") }]),
  ];
  return (
    <section id={REACH_ID} aria-labelledby="reach-heading" className="card card-border bg-base-100 self-start">
      <div className="card-body gap-4 p-5">
        <h2 id="reach-heading" className="text-xl font-bold tracking-tight">{copy("hosted.home.reach")}</h2>
        {buttons.map(({ href, glyph, text }, at) => (
          <a key={glyph} href={href} className={`${BUTTON} ${at === 0 ? FILLED : "btn-outline"}`} style={at === 0 && own.colour !== undefined ? filledIn(own.colour) : undefined}>
            <Glyph name={glyph} />
            <span className="min-w-0">{text}</span>
          </a>
        ))}
        {own.phone === null || own.callable ? null : <p className="wrap-anywhere">{own.phone}</p>}
        {own.address === null && own.area === null && own.hours.length === 0 ? null : (
          <dl className="flex flex-col gap-3">
            {own.address === null ? null : <Said label={copy("hosted.home.address")}>{own.address}</Said>}
            {own.area === null ? null : <Said label={copy("hosted.home.area")}>{own.area}</Said>}
            {own.hours.length === 0 ? null : (
              <Said label={copy("hosted.home.hours")}>
                {own.hours.map((line, at) => (
                  <span key={at} className="block">{line}</span>
                ))}
              </Said>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}

/** `preview`: drawn for the business before the page is public, off our own address, where its feed does not answer. */
export function HostedHome({ business, pages, preview }: { business: HomeBusiness; pages: readonly IndexedPage[]; preview?: { logo: string } }): React.JSX.Element {
  const { own } = business;
  const reach = reachable(own);
  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "one column: who, how to reach us, the offers, the questions, the guides, their footer" },
        medium: { kind: "declared", note: "the guides two a line" },
        wide: { kind: "declared", note: "who beside how to reach us, the offers in two columns, the guides three a line" },
      }}
    >
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-10">
        <div className="grid gap-8 lg:grid-cols-3">
          <div className={`flex min-w-0 flex-col gap-4 ${reach ? "lg:col-span-2" : "lg:col-span-3"}`}>
            <Logo business={business} large src={preview?.logo} />
            <h1 className="text-base-content text-4xl font-extrabold tracking-tight text-balance wrap-anywhere">{business.name}</h1>
            {business.line === null ? null : <p className="text-base-content/80 max-w-2xl text-lg wrap-anywhere">{business.line}</p>}
            {own.place === null ? null : (
              <p className="text-base-content/70 flex items-center gap-1.5">
                <Glyph name="map-pin" />
                <span className="min-w-0 wrap-anywhere">{own.place}</span>
              </p>
            )}
          </div>
          {reach ? <Reach own={own} /> : null}
        </div>

        {own.offers.length === 0 ? null : (
          <section aria-labelledby="offers">
            <h2 id="offers" className={HEADING}>{copy((own.kind === undefined ? undefined : OFFER_COPY[own.kind]) ?? "hosted.home.offer.other")}</h2>
            <ul className="grid gap-x-10 lg:grid-cols-2">
              {own.offers.map((offer) => (
                <li key={offer.name} className="border-base-300 flex min-w-0 items-baseline justify-between gap-4 border-b py-3">
                  <span className="min-w-0 wrap-anywhere">{offer.name}</span>
                  {offer.price === "" ? null : <span className="max-w-1/2 min-w-0 text-right font-semibold wrap-anywhere">{offer.price}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {own.asks.length === 0 ? null : (
          <section aria-labelledby="asks" className="w-full max-w-3xl">
            <h2 id="asks" className={HEADING}>{copy("hosted.home.asks")}</h2>
            <div className="flex flex-col gap-2">
              {own.asks.map((ask) => (
                <details key={ask.question} className="collapse collapse-arrow card-border bg-base-100">
                  <summary className="collapse-title min-h-12 font-semibold wrap-anywhere">{ask.question}</summary>
                  <p className="collapse-content whitespace-pre-line wrap-anywhere">{ask.answer}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        {pages.length === 0 ? null : (
          <section aria-labelledby="guides">
            <h2 id="guides" className={HEADING}>{copy("hosted.index.recent")}</h2>
            <GuideCards pages={pages} />
            <p className="mt-6">
              <a href={GUIDES_PATH} className="btn btn-outline min-h-11">
                <Glyph name="list" />
                {copy("hosted.gone.index")}
              </a>
            </p>
          </section>
        )}
      </main>
      <HostedFooter business={business} feed={preview === undefined} />
    </Surface>
  );
}

/** The whole homepage as its route answers it. `verification` is the head tag Search Console reads at a host's root. */
export async function homeDocument(a: { business: HomeBusiness; canonical: string; pages: readonly IndexedPage[]; verification: React.ReactNode }): Promise<string> {
  const { business, canonical } = a;
  const title = homeTitle(business), faq = faqSchema(business.own.asks, canonical);
  return hostedHtml({
    lang: readerTag(),
    title,
    head: (
      <>
        <HeadTags
          canonical={canonical}
          title={title}
          // With no line of its own the page has nothing to say of itself, so a search engine picks its own words.
          description={business.line === null ? undefined : indexDescription(business)}
          business={business}
          image={shareImageUrl(new URL(canonical).origin, null, business.name)}
          typed={[["property", "og:type", "website"]]}
        />
        {a.verification}
      </>
    ),
    body: (
      <>
        {[homeSchema({ business, canonical }), ...(faq === null ? [] : [faq])].map((block, at) => (
          <script key={at} type="application/ld+json" dangerouslySetInnerHTML={{ __html: block }} />
        ))}
        <HostedHome business={business} pages={a.pages} />
      </>
    ),
  });
}
