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
// `_address/resolve.ts`'s — the store, through `admitFreeScan` and
// `readCurrentReport`. This file holds no engine logic and renders no
// module itself.
//
// **Reserved names still resolve to fixtures**, and only reserved names:
// `_fixture/states.ts` answers for `example.com` and its subdomains and
// returns `null` for everything else, so every arm stays reviewable on a
// preview deployment while no real address can be served invented
// figures.
//
// **The `removed` arm never renders here.** A removed domain's address
// must answer `410 Gone` (owner ruling 2026-09-05, #28), and a Next
// `page.tsx` cannot set a status — the framework's three render
// interrupts produce 404, 403 and 401 and there is none for 410.
// `src/middleware.ts` rewrites
// a removed domain's report address to `GET /api/report/{domain}/removed`,
// the route handler that serves that body with that status, before this
// file is reached. The arm stays in the union and in `view.tsx` because
// the union is total and because a fixture preview of it must still
// render; what it does not do any more is decide the response.
//
// **No session read, no cookie set, no gate** (REQ-001 c6/c10): there is
// no auth call in this file and none in anything it imports.
//
// **No CDN cache** (WO-282 step 22): the `refused` and `scanning` arms
// depend on the visitor, so the render is not shared. `force-dynamic` plus
// `revalidate = 0` says so to Next and to any proxy in front of it.
//
// **`noindex` twice over** (ADR-002, REQ-001 c8): the meta tag is the
// `metadata` export below, and the `X-Robots-Tag` header is declared for
// this path in `next.config.ts` so it rides on every response the path
// produces, the 308 included. Neither half is enough alone.
import { permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { parseDomain } from "@/lib/scan/domain";
import { headers } from "next/headers";
import { networkKeyOf } from "@/lib/scan/admission";
import { canonicalRedirect } from "./_address/canonical";
import { AddressView } from "./_address/view";
import type { AddressState } from "./_address/state";
import { resolveAddress } from "./_address/resolve";
import { fixtureStateFor } from "./_fixture/states";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { publicMetadata } from "../../_seo/metadata";
import { CHECKOUT_QUERY_KEY, refusalIn, type PricingSearchParams } from "../../pricing/state";
import { placesTaken } from "@/lib/account/offer/places";
import { phaseAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";

/** The founder places taken, read on the server for the report's close; none is read once the Founding 20 Launch has ended. */
const takenNow = async (): Promise<number | null> => (phaseAt(now()).phase !== "launch" ? null : ((await placesTaken())?.taken ?? null));

export const dynamic = "force-dynamic";
export const revalidate = 0;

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
  return publicMetadata({
    seo: PUBLIC_ROUTE_SEO.report,
    path: parsed.ok ? `/scan/${parsed.domain}` : PUBLIC_ROUTE_SEO.report.route,
    vars: { domain: parsed.ok ? parsed.domain : raw },
  });
}

/** REQ-001 c4: a segment that does not parse is answered with the
 *  `malformed` arm — one written line and the landing field — never a 404
 *  and never a scan. Every other arm comes from the store, except on a
 *  reserved name, where the fixture answers instead. */
async function resolve(rawSegment: string): Promise<AddressState> {
  const parsed = parseDomain(rawSegment);
  if (!parsed.ok) {
    return { kind: "malformed", problem: parsed.problem, value: rawSegment };
  }

  const fixture = fixtureStateFor(parsed.domain);
  if (fixture !== null) return fixture;

  // The visitor's network, hashed at the seam that owns the hashing — the
  // raw address never enters this file (BP-023: `networkKeyOf` never
  // returns one).
  return resolveAddress({ rawSegment, network: networkKeyOf(await headers()) });
}

export default async function ScanAddressPage({
  params,
  searchParams,
}: {
  params: Promise<{ domain: string }>;
  searchParams?: Promise<PricingSearchParams>;
}): Promise<React.JSX.Element> {
  const { domain } = await params;
  const raw = decodeURIComponent(domain);

  // REQ-001 c2: one address per domain. The 308 happens before any arm
  // renders, so no arm is ever served at two URLs.
  const redirectTo = canonicalRedirect(raw);
  if (redirectTo !== null) permanentRedirect(redirectTo.redirectTo);

  // Each read starts at once, so the report waits on the slowest, never on their sum.
  const [state, taken, query] = await Promise.all([resolve(raw), takenNow(), searchParams]);
  // No `Surface` here. ADR-093 decision 6 puts one at every *screen* root,
  // and seven arms are seven screens with seven different band behaviours —
  // a long report that goes two columns at `medium`, and six short panes
  // that never do. `view.tsx` declares each arm's own arms, and the
  // `removed` arm brings its own from `_address/removal.tsx` (#28), so a
  // wrapper here would make two `[data-surface]` roots on that one arm.
  // A refused checkout from this report's offer comes back with its marker, and the offer states it in its own line.
  const checkoutRefused = refusalIn(query?.[CHECKOUT_QUERY_KEY]);
  return <AddressView state={state} offer={{ refused: checkoutRefused, taken }} />;
}
