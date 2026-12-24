// BUILD §4.1 — the one public report address
//
// Resolves `/scan/{domain}`, 308s any non-canonical written form of it to
// the one address for it, renders exactly one arm of the closed state
// union, and marks every response `noindex`. It never answers with a blank
// page, a 404 or an unhandled error: a segment that does not parse is the
// `malformed` arm, not a 404, and a removed report serves its line with
// HTTP 200.
//
// A thin adapter (`ARCHITECTURE.md` rule 1): the parse is `parseDomain`'s,
// the redirect policy is `_address/canonical.ts`'s, the rendering is
// `_address/view.tsx`'s, and what a visit resolves to is
// `_address/resolve.ts`'s — the store, through `readCurrentReport`, never
// the visitor. This file holds no engine logic and renders no
// module itself.
//
// **Reserved names still resolve to fixtures**, and only reserved names:
// `_fixture/states.ts` answers for `example.com` and its subdomains and
// returns `null` for everything else, so every arm stays reviewable on a
// preview deployment while no real address can be served invented
// figures.
//
// **A removed report shows its removal line here** (200, `noindex`) from the clear after the takedown;
// `next.config.ts` rewrites its address to the 410 handler from the next deploy (SPEC §2).
//
// **No session read, no cookie set, no gate** (REQ-001 c6/c10): there is
// no auth call in this file and none in anything it imports.
//
// **Rendered once per change** (SPEC §2): the render reads no header, query or
// visitor, so one copy is served from the CDN. Each writer clears the
// domain's tag, the tick clears it when the clock re-answers the report, and
// the offer's writers clear `offer`; the hour is the ceiling for the rest.
//
// **`noindex` twice over** (ADR-002, REQ-001 c8): the meta tag is the
// `metadata` export below, and the `X-Robots-Tag` header is declared for
// this path in `next.config.ts` so it rides on every response the path
// produces, the 308 included. Neither half is enough alone.
import { cache } from "react";
import { permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { parseDomain } from "@/lib/scan/domain";
import { canonicalRedirect } from "./_address/canonical";
import { AddressView } from "./_address/view";
import type { AddressState } from "./_address/state";
import { resolveAddress } from "./_address/resolve";
import { fixtureStateFor } from "./_fixture/states";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { publicMetadata } from "../../_seo/metadata";
import { reportPicture } from "../../_seo/share-card";
import { shownReading } from "@/lib/scan/shown-score";
import { REFUSED_IN_QUERY } from "./_modules/pricing";
import { placesTaken } from "@/lib/account/offer/places";
import { phaseAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { offerCached, taggedForReport } from "@/lib/scan/report-cache";

/** The founder places taken, kept under the offer's tag; none is read once the Founding 20 Launch has ended. An unread count
 *  is not kept: it is left out, so the browser reads `/offer/spots` itself rather than the copy drawing none for an hour. */
async function takenNow(): Promise<number | null | undefined> {
  if (phaseAt(now()).phase !== "launch") return null;
  const read = async (): Promise<number> => {
    const places = await placesTaken();
    if (places === null) throw new Error("places unread");
    return places.taken;
  };
  return offerCached("places-taken", read).catch(() => undefined);
}

export const dynamic = "force-static";
// Equal to `expireTime`, so no copy outlives the hour a missed clear waits.
export const revalidate = 3600;

/** No address is built ahead of a request; each is rendered on its first visit. */
export function generateStaticParams(): { domain: string }[] {
  return [];
}

/**
 * ADR-002: report pages are `noindex` forever and in no sitemap. The meta
 * half of that promise; `next.config.ts` carries the header half.
 *
 * Since issue #326 the directive is no longer written here — it is the
 * `indexable: false` on this route's row in `_seo/routes.ts`, the same row
 * the app host's sitemap reads, so the page and the sitemap can no longer
 * disagree about it. What this function adds is the rest of the `<head>`:
 * a title and a description that name the domain (REQ-001 c7's copied
 * address unfurls per-domain or it says nothing), and the canonical
 * address, which is the *canonical* domain and not the segment as written
 * — ADR-020's one parser, and the address this page 308s to anyway.
 *
 * A segment that does not parse has no canonical to name: REQ-001 c4's
 * `malformed` arm is one written line, not a report, and the row's pattern
 * is passed instead of a composed address.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ domain: string }>;
}): Promise<Metadata> {
  const { domain } = await params;
  const raw = decodeURIComponent(domain);
  const parsed = parseDomain(raw);
  if (!parsed.ok) return publicMetadata({ seo: PUBLIC_ROUTE_SEO.report, path: PUBLIC_ROUTE_SEO.report.route, vars: { domain: raw } });
  const state = canonicalRedirect(raw) === null ? await resolve(raw) : null;
  const reading = shownReading(state?.kind === "report" ? state.report : null, now());
  return publicMetadata({
    seo: PUBLIC_ROUTE_SEO.report,
    path: `/scan/${parsed.domain}`,
    vars: { domain: parsed.domain },
    picture: reportPicture(parsed.domain, reading.kind === "unmeasured" ? null : reading.value),
  });
}

/** REQ-001 c4: a segment that does not parse is answered with the
 *  `malformed` arm — one written line and the landing field — never a 404
 *  and never a scan. Every other arm comes from the store, except on a
 *  reserved name, where the fixture answers instead. */
const resolve = cache(async (rawSegment: string): Promise<AddressState> => {
  const parsed = parseDomain(rawSegment);
  if (!parsed.ok) {
    return { kind: "malformed", problem: parsed.problem, value: rawSegment };
  }

  const fixture = fixtureStateFor(parsed.domain);
  if (fixture !== null) return fixture;
  const [state] = await Promise.all([resolveAddress({ rawSegment }), taggedForReport(parsed.domain)]);
  // A read that failed throws, so the CDN keeps its last good copy instead of storing the failure.
  if (state.kind === "refused" && state.refusal.reason === "unavailable") throw new Error(`report ${parsed.domain}: the store could not be read`);
  return state;
});

export default async function ScanAddressPage({ params }: { params: Promise<{ domain: string }> }): Promise<React.JSX.Element> {
  const { domain } = await params;
  const raw = decodeURIComponent(domain);

  // REQ-001 c2: one address per domain. The 308 happens before any arm
  // renders, so no arm is ever served at two URLs.
  const redirectTo = canonicalRedirect(raw);
  if (redirectTo !== null) permanentRedirect(redirectTo.redirectTo);

  // Each read starts at once, so the report waits on the slowest, never on their sum.
  const [state, taken] = await Promise.all([resolve(raw), takenNow()]);
  // No `Surface` here. ADR-093 decision 6 puts one at every *screen* root,
  // and seven arms are seven screens with seven different band behaviours —
  // a long report that goes two columns at `medium`, and six short panes
  // that never do. `view.tsx` declares each arm's own arms, and the
  // `removed` arm brings its own from `_address/removal.tsx` (#28), so a
  // wrapper here would make two `[data-surface]` roots on that one arm.
  // A refused checkout comes back with its marker in the address, which the browser reads, so the copy stays one for everyone.
  return <AddressView state={state} offer={{ refused: REFUSED_IN_QUERY, taken }} />;
}
