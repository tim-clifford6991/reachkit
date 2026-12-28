// BUILD §3 — the public chrome: the header.
// src/app/(public)/_chrome/Header.tsx
//
// Board `PubLanding`:
//
//   · **The header** — sticky in one block with the offer banner above it, a 78% surface ground under a 12px blur. The
//     mark and *How it works · Pricing · About · Free tools* on the left; on the right the one theme
//     button, *Sign in* as a ghost, *Scan My Site* outlined (the free page's button once it is open,
//     so no link beside it names that page again) and *Start Now* solid.
//     The link to the page the reader is on is in the primary ink, with
//     `aria-current` (`NavLink`). The `/app` shell keeps its three-way dropdown.
//   · **Below `lg`** the links move into a daisyUI `drawer` from the right;
//     with the scan, which leaves the bar below `md`; below `sm` the switch follows, and *Sign in*
//     below 360. *Start Now* never leaves the bar, and the bar never wraps.
//
// On the landing the scan brings the hero's field into view (`HeaderArm.tsx`), so the page keeps
// exactly one submit control; elsewhere it links to it. SPEC §1: the same chrome on every public
// route, the report adding its copy control.
//
// **A Server Component, and it takes no path.** The pieces that follow the address or answer a
// click are client leaves in `./HeaderArm.tsx` and hold no copy key; every `copy()` call below runs
// on the server, and each leaf is handed its sentence already written.
//
// **Signed in** *Sign in*, the scan and *Start Now* give way to one solid *Dashboard* into `/app`,
// in the bar and never in the drawer. The page is static, so it paints signed out and `SignedIn`
// switches it after hydration; `/app`'s own gate sends a site-less account on to `/setup`.
//
// **The blur is a layer, not the header's own style.** `backdrop-filter` on
// an element makes it the containing block of its fixed descendants, and
// the drawer's panel is one: on the header itself it would open inside the
// bar instead of over the screen.
import type React from "react";
import { ArrowRight, Menu } from "lucide-react";
import Link from "next/link";
import { turned } from "@/lib/free-page/turn";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { Brand } from "@/app/_brand/Brand";
import { ThemeSwitch } from "@/app/_theme/ThemeSwitch";
import { now } from "@/lib/config/now";
import { priceAt, SALES } from "@/lib/account/offer/launch";
import { OfferBanner } from "./OfferBanner";
import { SCAN_LOOK } from "../_landing/sections";
import { DrawerLinks, HeaderCopyLink, HeaderCta, NavLink, SignedIn, ToField, type CtaWords } from "./HeaderArm";

/** Which of the copy control's two homes a render is drawing — a slot
 *  name, never a sentence. Bound to a name because the copy sweep reads a
 *  bare JSX attribute string as product voice, and it is right to. */
const PLACE = { bar: "bar", menu: "menu" } as const;

/** The nav's links, rendered in the bar from `lg` and in the drawer below
 *  it. One list, so the bar and the drawer never offer different places. */
const LINKS: readonly { href: string; key: CopyKey }[] = [
  { href: "/how-it-works", key: "chrome.nav.works" },
  { href: "/pricing", key: "chrome.nav.pricing" },
  { href: "/about", key: "chrome.nav.about" },
  { href: "/tools", key: "chrome.nav.tools" },
];

/** The switch's two names, resolved here so the client leaf holds no key. */
function switchNames(): { toDark: string; toLight: string } {
  return { toDark: copy("chrome.theme.to-dark"), toLight: copy("chrome.theme.to-light") };
}

/** The buttons' words for every page and phase, so the leaf holds no key and turns at a sale's end without a request. */
function ctaWords(): CtaWords {
  // Each phase's price is read at its own last moment; the standing price from the last sale's end on.
  const start = (at: number): string => copy("offer.start.priced", { price: priceAt(new Date(at)) });
  return {
    scan: turned("landing.submit.label"),
    start: { ...Object.fromEntries(SALES.map((sale) => [sale.phase, start(sale.ends - 1)])), standing: start(Math.max(...SALES.map((sale) => sale.ends))) },
    builtAt: now().getTime(),
    overview: copy("first-page.overview"),
  };
}

/** The pages *Sign in* names. */
const SIGNIN_AT = ["/signin"] as const;

/** The board's pale ground behind the current nav link (`.pnav a[aria-current]`). */
const CURRENT_GROUND = "aria-[current=page]:bg-primary/10";

/** The phone drawer's one toggle. */
const MENU_TOGGLE_ID = "public-menu";

/** Draws the ring on the drawer's `<label>` buttons when its hidden toggle has keyboard focus — the
 * toggle itself has no box to draw one on (the `/app` shell's `DRAWER_FOCUS_RING`). */
const MENU_FOCUS_RING = [
  "[.drawer-toggle:focus-visible~*_&]:outline-solid",
  "[.drawer-toggle:focus-visible~*_&]:outline-2",
  "[.drawer-toggle:focus-visible~*_&]:outline-offset-2",
  "[.drawer-toggle:focus-visible~*_&]:outline-primary",
].join(" ");

/**
 * The drawer below `lg`: the links, the report's copy control and — below
 * `sm`, where the bar has no room for them — the theme switch and *Sign in*
 * (signed out only).
 */
function PhoneMenu(): React.JSX.Element {
  return (
    <div className="drawer drawer-end w-auto lg:hidden" data-testid="public-header-menu">
      <input id={MENU_TOGGLE_ID} type="checkbox" className="drawer-toggle" aria-label={copy("chrome.nav.menu")} />
      <div className="drawer-content">
        <label htmlFor={MENU_TOGGLE_ID} className={`btn btn-outline btn-square ${MENU_FOCUS_RING}`}>
          <Menu size={20} strokeWidth={1.75} aria-hidden />
        </label>
      </div>
      <div className="drawer-side z-40">
        <label htmlFor={MENU_TOGGLE_ID} className="drawer-overlay" aria-hidden="true" />
        <div className="bg-base-100 flex min-h-full w-72 max-w-[85vw] flex-col gap-4 p-4">
          <DrawerLinks toggleId={MENU_TOGGLE_ID}>
            <ul className="menu w-full p-0">
              {LINKS.map((link) => (
                <li key={link.href}>
                  <NavLink href={link.href} className={CURRENT_GROUND}>
                    {copy(link.key)}
                  </NavLink>
                </li>
              ))}
              <HeaderCopyLink place={PLACE.menu} label={copy("copy-link.label")} />
            </ul>
            <div className="border-base-300 border-t pt-4 sm:hidden">
              <ThemeSwitch names={switchNames()} />
            </div>
            <SignedIn
              out={
                <>
                  <ToField className={`${SCAN_LOOK} group-has-[[data-paid],[data-no-sale]]/shell:hidden md:hidden`}>{turned("landing.submit.label")}</ToField>
                  <NavLink href="/signin" at={SIGNIN_AT} className="btn btn-ghost justify-start sm:hidden">
                    {copy("chrome.nav.signin")}
                  </NavLink>
                </>
              }
            />
          </DrawerLinks>
        </div>
      </div>
    </div>
  );
}

export function Header(): React.JSX.Element {
  return (
    <div className="sticky top-(--head-top) z-30">
      <OfferBanner />
      <header className="border-base-300 relative isolate border-b" data-testid="public-header">
        <div aria-hidden className="bg-base-100/78 absolute inset-0 -z-10 backdrop-blur-md" />
        {/* No `flex-wrap`: a bar that wraps is a bar that grew instead of
            one that chose. What does not fit is in the drawer. Below `sm` the
            gaps close up so the whole wordmark fits even in the fallback font. */}
        <nav className="navbar mx-auto max-w-6xl gap-1 px-4 sm:gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-6">
            <Brand href="/" name={copy("chrome.wordmark")} testId="public-brand" />
            <ul className="hidden items-center gap-1 lg:flex">
              {LINKS.map((link) => (
                <li key={link.href}>
                  <NavLink href={link.href} className={`btn btn-ghost btn-sm font-medium ${CURRENT_GROUND}`}>
                    {copy(link.key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-none items-center gap-1 sm:gap-2">
            <HeaderCopyLink place={PLACE.bar} label={copy("copy-link.label")} />
            <span className="hidden sm:inline-flex" data-testid="public-header-theme">
              <ThemeSwitch names={switchNames()} />
            </span>
            <SignedIn
              out={
                <>
                  <NavLink href="/signin" at={SIGNIN_AT} className="btn btn-ghost btn-sm px-2 max-[359px]:hidden sm:btn-md">
                    {copy("chrome.nav.signin")}
                  </NavLink>
                  <HeaderCta words={ctaWords()} />
                </>
              }
              in={
                <Link href="/app" className="btn btn-primary btn-sm group-has-[[data-no-sale]]/shell:max-sm:hidden" data-testid="public-header-app">
                  {copy("chrome.cta.app")}
                  <ArrowRight aria-hidden size={16} strokeWidth={1.75} />
                </Link>
              }
            />
            <PhoneMenu />
          </div>
        </nav>
      </header>
    </div>
  );
}
