import type { NextConfig } from "next";
import { derivation, factsVersion, plannerVersion, standardVersion, textVersion } from "./scripts/derivation.mjs";
import { removedDomains } from "./scripts/removed-domains.mjs";
import { contentSecurityPolicy, demoOrigins, STATIC_PAGES_SOURCE } from "./src/app/_root/csp";

// BP-001's own file (`code:` glob `next.config.ts`). WO-001 step 3 and the
// file plan: typed config; `serverExternalPackages` for the Supabase admin
// client; a build that hides a type error defeats the pins-first CI order
// BP-005's NFR budget states, so only CI's sweep leaves the check out.
// ADR-002 / REQ-001 c8 (issue #13): "Every response from /scan/{domain} —
// report, removal line, malformed line, refusal, cooldown, progress —
// carries `noindex` as both a meta tag and an `X-Robots-Tag` header, and
// no sitemap the product publishes names a report address." The meta half
// is the route's own `metadata` export; this is the header half, declared
// here rather than in `src/middleware.ts` so the authorisation allow-list
// keeps one job. It applies to every response the path produces, the 308
// included, which is what "every response" asks for.
//
// One value, now on two sources: `/veto/:token` (issue #144) carries a
// single-use stop token in its path, and an indexed one is a stop link
// published to everyone. Hence the name is the header's, not the report's.
const NOINDEX = "noindex, nofollow" as const;

// ── Issue #331: the response headers every ReachKit-served byte carries ──
//
// Four of the five headers this issue names are the same on every request,
// so they are declared here, where they reach *everything* the deployment
// serves — the routed responses, the `/_next/static` bundles and the
// favicon alike. `src/middleware.ts` never sees those last two (its
// `matcher` excludes them on Next's own recommendation), which is why this
// is the right home for a fixed header and the wrong one for a per-request
// value.
//
// **The fifth, the CSP, is not here, and cannot be.** The issue asks for a
// *nonce-based* policy: a fresh, unpredictable `'nonce-…'` per request, so
// that the only inline script a browser will run is the one this server
// emitted. `headers()` is evaluated once, at build, for every request
// alike, so a nonce written here would be a constant — which is to say not
// a nonce at all. Next's own guide puts it in the proxy for exactly this
// reason ("Proxy enables you to add headers and generate nonces before the
// page renders", `01-app/02-guides/content-security-policy.md`), and the
// renderer reads the nonce back off the *request* header the proxy set
// (`next/dist/server/app-render/app-render.js`, `parseRequestHeaders`).
// So `src/middleware.ts` owns the CSP — including its `frame-ancestors` —
// and this file owns the fixed CSP of what the middleware skips: the machine
// endpoints (`MACHINE_CSP`), which render nothing, the static pages, which
// reflect no request value, and the live demo's host.
//
// Every value below is internal (rule 1.1): a header's wire name and its
// attributes. None is a sentence anybody reads, so none is a copy key.

/** Two years, subdomains included. `preload` is deliberately absent: the
 *  browser preload list is a one-way door owned by whoever runs the
 *  domain, not by this file, and the header earns its keeping without it.
 *  The value is written once, here, and read nowhere else. */
const HSTS = "max-age=63072000; includeSubDomains" as const;

/** The origin, never the path, and nothing at all cross-scheme. This is
 *  also what a customer's own `content.` host sends when a visitor clicks
 *  out of their published page. */
const REFERRER_POLICY = "strict-origin-when-cross-origin" as const;

/** Every powerful feature this product does not use, denied to itself and
 *  to anything it embeds. The list is the recognised feature names only —
 *  an unrecognised one is not stricter, it is a console error on every
 *  route. */
const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "camera=()",
  "geolocation=()",
  "gyroscope=()",
  "magnetometer=()",
  "microphone=()",
  "payment=()",
  "usb=()",
].join(", ");

/** The headers every response carries, whatever it is. Exported so
 *  `tests/app/security-headers.test.ts` asserts the set itself rather than
 *  a paraphrase of it. */
export const SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: "Strict-Transport-Security", value: HSTS },
  { key: "Referrer-Policy", value: REFERRER_POLICY },
  { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

/** ReachKit's own hosts, where `src/middleware.ts`'s matcher skips the
 *  machine endpoints and the static pages; it states the same value as a literal, because Next
 *  reads that file's `config` from source. On any other host the middleware states the policy. */
const REACHKIT_HOSTS = "(?:dev\\.)?reachkit\\.app" as const;

/** The JSON-only endpoints the middleware does not stamp: nothing on them
 *  renders, so the policy loads nothing and is framed by nothing. */
const MACHINE_CSP = "default-src 'none'; frame-ancestors 'none'" as const;
const MACHINE_SOURCES = ["/api/jobs/:path*", "/api/stripe/webhook", "/api/health"] as const;

/** The live demo's host answers from the CDN with no function: its `/app` addresses are the demo's cached copy, and
 *  every other path but the copy's own assets goes to the app host, so no account screen and no `/demo/live` is
 *  reachable there. `src/middleware.ts`'s matcher skips the same host as a literal. */
const DEMO = demoOrigins();
const ON_DEMO = DEMO === null ? [] : [{ type: "host" as const, value: new URL(DEMO.demo).hostname.replaceAll(".", "\\.") }];
const DEMO_LEAVES = "/:path((?!app(?:/|$)|_next/|brand/|icon\\.|apple-icon\\.|manifest\\.webmanifest$).*)";

const nextConfig: NextConfig = {
  // The same run's `typecheck · lint` job checks the same files, once instead of in every part of the sweep.
  typescript: { ignoreBuildErrors: process.env.RK_LAYOUT_PART !== undefined },
  // The Tailwind compiler and its native addons are required as they ship, never bundled: the
  // hosted `/style.css` route runs them once, during `next build`.
  serverExternalPackages: ["@supabase/supabase-js", "@tailwindcss/postcss", "@tailwindcss/oxide", "lightningcss"],
  // Issue 1481: the deployment's derivation — a fingerprint of the files the
  // re-score reads a scan with. The `scan/rescore` run after a deploy asks
  // one guarded apply by itself when it finds none at this value. The facts
  // version keys the stored page facts it scores from (`fetch_facts`); the
  // text version keys the stored text the grounding reads (`fetch_text`). The planner re-commits each week once it moves;
  // the standard reads each waiting draft again.
  env: { RK_DERIVATION: derivation(), RK_FACTS_VERSION: factsVersion(), RK_TEXT_VERSION: textVersion(), RK_PLANNER: plannerVersion(), RK_STANDARD: standardVersion() },
  // Issue 1514: each route group has its own root layout, so a hosted page
  // can state its site's language on `<html>`. An address no route matches
  // then has no root layout to render in; `src/app/global-not-found.tsx` is
  // Next's file for exactly that case.
  // SRI on Next's bootstrap and preinit script files; client-component and lazily loaded chunks load under `'self'` only.
  // A tab link prefetched in full, on hover or touch, is reused for 30 s; every other signed-in screen keeps `dynamic`'s 0 and is read fresh.
  experimental: { globalNotFound: true, sri: { algorithm: "sha256" }, staleTimes: { static: 30 } },
  // Equal to the hosted route's revalidate, so no stale-while-revalidate is sent: a cleared copy waits for a fresh render.
  expireTime: 3600,
  // Issue #782: the waiting screen is gone — a founder waits for their pass
  // inside the app, where the side panel says which step is running. An old
  // tab or a saved link still reaches the app.
  // Owner R7: Settings' retired tabs answer 308 to the card that took them in, so links in sent mail keep landing.
  async redirects() {
    return [
      { source: "/setup/waiting", destination: "/app", permanent: false },
      // The Google and AI details are the Pages screen, ranked by what each counted; the demo host answers the same.
      { source: "/app/search", destination: "/app/pages?rank=impressions", permanent: true },
      { source: "/app/ai-answers", destination: "/app/pages?rank=read-by-ai", permanent: true },
      { source: "/app/settings/market", destination: "/app/settings#market", permanent: true },
      { source: "/app/settings/voice", destination: "/app/settings#voice", permanent: true },
      { source: "/app/settings/publishing", destination: "/app/settings/pages#publishing", permanent: true },
      { source: "/app/settings/mail", destination: "/app/settings/pages#mail", permanent: true },
      { source: "/app/settings/billing", destination: "/app/settings/account#billing", permanent: true },
      ...(DEMO === null ? [] : [{ source: DEMO_LEAVES, has: ON_DEMO, destination: `${DEMO.app}/:path`, permanent: true }]),
    ];
  },
  // A removed report's address answers 410 from the handler that re-checks it; the page shows the removal line until then.
  async rewrites() {
    const domains: string[] = await removedDomains();
    return {
      beforeFiles: [
        ...domains.map((d) => ({ source: `/scan/${d}`, destination: `/api/report/${d}/removed` })),
        ...(DEMO === null ? [] : [{ source: "/app/:path*", has: ON_DEMO, destination: "/demo/live/:path*" }]),
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      // Issue #331: every path, every response.
      {
        source: "/(.*)",
        headers: [...SECURITY_HEADERS],
      },
      // The mail's webfont: an inbox loads it from another origin, and a browser drops a cross-origin font without this.
      { source: "/fonts/:file*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      ...MACHINE_SOURCES.map((source) => ({
        source,
        has: [{ type: "host" as const, value: REACHKIT_HOSTS }],
        headers: [{ key: "Content-Security-Policy", value: MACHINE_CSP }],
      })),
      // The static pages, served from the CDN with no function on ReachKit's own hosts, under the
      // fixed policy. The toolbar's origins follow the deployment the build is for.
      {
        source: STATIC_PAGES_SOURCE,
        has: [{ type: "host" as const, value: REACHKIT_HOSTS }],
        headers: [
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy("fixed", false, false, process.env.VERCEL_ENV !== "production"),
          },
        ],
      },
      // The demo is a cached copy, so it carries no nonce, and only the app host may frame it; its site icons 308 to the app host.
      ...(DEMO === null
        ? []
        : [
            {
              source: "/:path*",
              has: ON_DEMO,
              headers: [
                {
                  key: "Content-Security-Policy",
                  value: contentSecurityPolicy("fixed", process.env.NODE_ENV === "development", DEMO.app, process.env.VERCEL_ENV !== "production", DEMO.app),
                },
              ],
            },
          ]),
      // A copy of the product that is not production stays out of every index, on every host it serves.
      ...(process.env.VERCEL_ENV === "production"
        ? []
        : [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: NOINDEX }] }]),
      {
        source: "/scan/:domain",
        headers: [{ key: "X-Robots-Tag", value: NOINDEX }],
      },
      // Issue #144: the veto link's address, on the same footing and for a
      // stricter reason — an indexed `/veto/{token}` is a stop link
      // published to everyone who can read a search result. The meta half
      // is the route's own `metadata` export.
      {
        source: "/veto/:token",
        headers: [{ key: "X-Robots-Tag", value: NOINDEX }],
      },
      // A tool's answer about a visitor's own page; the tool's plain address stays indexed.
      { source: "/tools/:tool", has: [{ type: "query" as const, key: "url" }], headers: [{ key: "X-Robots-Tag", value: NOINDEX }] },
      // A lead's free page: unlisted, its id the only way to it.
      { source: "/first-page", headers: [{ key: "X-Robots-Tag", value: NOINDEX }] },
      { source: "/first-page/:leadId", headers: [{ key: "X-Robots-Tag", value: NOINDEX }] },
    ];
  },
};

export default nextConfig;
