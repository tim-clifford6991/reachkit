// src/app/(public)/layout.tsx
//
// BP-001 decision "three route groups — `(public)`, `(account)`, `(hosted)`
// — with the authorisation rule attached to the group rather than to the
// route". This group declares nothing about sessions — "Every route under
// `src/app/(public)/**` renders without a session, a cookie or a payment" —
// and the group's own existence, matched by `src/middleware.ts`, is the
// authorisation boundary. There is no check to write in this file.
//
// **It is no longer a pass-through** (issue #266). The owner's 2026-09-07
// review of dev — "barely a shell — we are clearly missing the UI framework,
// navbars, footers" — is answered here, once, for every public route:
// `/`, `/pricing`, `/signin`, `/scan/{domain}`, `/veto/{token}`,
// `/opt-out/{token}` and the three legal pages all render inside the same
// header and footer with no per-route edit. That is the whole reason the
// chrome lives in the group layout rather than in a component each screen
// remembers to call: a screen that forgot it would be the only way to break
// the promise, and there is no screen that renders it.
//
// **The same header on every public route** (docs/SPEC.md §1 Same chrome
// on every public page: no exceptions). What changes between routes is where the scan
// goes — on `/` it brings the hero's own field into view, elsewhere it links
// to the landing — and the report address adds its copy control beside the
// pair. `_chrome/action.ts`'s `headerActionFor` is that one rule.
//
// **`(account)` and `(hosted)` get none of this.** §4.4's sidebar is the
// app shell's own chrome, and a hosted page is the customer's site, not
// ours — putting our header on it would be the product speaking on someone
// else's domain.
//
// **A Server Component, and #988 is why.** It used to be `"use client"` for
// one call to `usePathname()`, and that one call decided the client graph of
// every public route: a client layout makes `Header`, `Footer` and `Brand`
// client components, which drags their `copy()` import — and with it all
// sixteen copy partitions — into the bundle a stranger downloads before
// reading the landing page. That was 39 kB of the 130 kB the landing was
// over its script budget by.
//
// The path is still read with `usePathname()`, because it has to be: a
// `<Link>` from `/` to `/pricing` re-renders the page under this layout and
// not the layout itself, so an arm decided here, once per request, would
// keep offering the landing's field on a screen that has no field. What
// changed is *who* reads it — `_chrome/HeaderArm.tsx`, two client leaves
// that hold no copy key, below a server-rendered bar.
//
// **Owner 2026-09-26 (#1125): the header knows who is signed in.** No
// session is read here: the marketing pages are served static (owner R-B,
// 2026-11-07), so the header's client leaf asks after paint
// (`_chrome/HeaderArm.tsx`). The routes that render per request declare it
// themselves. The reads beneath it (the scanned-sites count, the newest
// articles, the founder's line) are taken at build and never regenerated: the
// static pages' CSP lists their inline scripts by hash.
import type React from "react";
import { Header } from "./_chrome/Header";
import { OfferBanner } from "./_chrome/OfferBanner";
import { Footer } from "./_chrome/Footer";
import { Motion } from "./_chrome/Motion";
import { startCheckout } from "./pricing/actions";
import { REFUSED_IN_QUERY, StartBar } from "./scan/[domain]/_modules/pricing";
import { ENTER_PUBLIC } from "@/ui/motion";
import ReachKitDocument from "../_root/document";

export default function PublicLayout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    // A column at least the viewport tall, so the footer sits at the bottom
    // of a short page. `data-public-shell` is the hook `surface.css` reads
    // to let a declared screen (sign-in) fill what the chrome leaves.
    // A root layout since issue 1514, so it renders ReachKit's document.
    <ReachKitDocument>
      <div data-public-shell className={`group/shell flex min-h-svh flex-col ${ENTER_PUBLIC}`}>
        <OfferBanner />
        <Header />
        {children}
        <Footer />
        <StartBar startAction={startCheckout.bind(null, "bar")} refused={REFUSED_IN_QUERY} />
        <Motion />
      </div>
    </ReachKitDocument>
  );
}
