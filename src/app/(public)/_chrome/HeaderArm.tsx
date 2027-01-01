// BUILD §3 — the pieces of the public header that follow the address, and
// the few that answer a click.
// src/app/(public)/_chrome/HeaderArm.tsx
//
// `Header.tsx` is a Server Component and draws the whole bar; these two are
// the only parts of it that cannot be, because what they draw depends on
// which public route the reader is on and that can change without a request.
// A `<Link>` from `/` to `/pricing` re-renders the page beneath the group
// layout and not the layout itself, so a header arm decided once on the
// server would still be offering the landing's field on a screen that has
// no field — a control that does nothing, which is the defect SPEC §1
// Every control acts names. `usePathname()` is what follows the address, and
// `./action.ts` is the rule it applies.
//
// **They hold no copy key**. Each sentence arrives already written, resolved by `Header.tsx` on the
// server — the convention `GrowthLine` and `FieldCta` already state. That is what keeps the merged
// copy registry, 39 kB of it, out of every public route's client bundle.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CopyLink } from "../scan/[domain]/_address/copy-link";
import { focusField } from "../_landing/FieldCta";
import { FIELD_SECTION_ID, SCAN_LOOK } from "../_landing/sections";
import { headerActionFor, type HeaderAction } from "./action";
import { ByPhase } from "./launch-leaf";
import type { Phase } from "@/lib/account/offer/launch";

/**
 * The arm this render is at.
 *
 * `usePathname()` answers `null` where there is no router — a bar rendered
 * on its own by `src/app/global-not-found.tsx`'s own test, and by anything else
 * that draws the chrome outside a route. No address is not the landing and
 * not a report, so it takes the plain pair, which is the arm every public
 * route but those two takes anyway.
 */
function armHere(pathname: string | null): HeaderAction {
  return headerActionFor(pathname ?? "");
}

/**
 * A way to the landing's field, in whichever of its two forms this route
 * takes: on the landing it is a button that brings the field into view with
 * the cursor in it, so the page keeps exactly one submit control; everywhere
 * else it is a link to that field on the landing. Every free first page in the
 * chrome is this (SPEC §1 One field).
 */
export function ToField(p: { className: string; children: React.ReactNode }): React.JSX.Element {
  return armHere(usePathname()).kind === "landing" ? (
    <button type="button" data-to-field className={p.className} onClick={() => focusField()}>
      {p.children}
    </button>
  ) : (
    <Link href={`/#${FIELD_SECTION_ID}`} className={p.className}>
      {p.children}
    </Link>
  );
}

/** The header buttons' words, written by the server: the free first page, Start by phase, and a paid first page's way on. */
export type CtaWords = { scan: string; start: Partial<Record<Phase, string>>; builtAt: number; overview: string };

/** The pages with their own price card at `#start`: the report and the free first page. */
const STARTS = ["/scan/", "/first-page/"];
const CTA = "btn btn-primary btn-sm px-3 sm:btn-md sm:px-4";
/** Someone who has paid, or is on a step of the free page, is asked to start nothing else. */
const UNPAID = "group-has-[[data-paid],[data-no-sale]]/shell:hidden";

/** Narrower from `lg` to `xl`, where a report's copy link and the nav share the bar. */
const SCAN = `${SCAN_LOOK} lg:max-xl:px-2 max-md:hidden ${UNPAID}`;
/** On a page with its own price card the plain Start gives way; the price card is a `div`, so the section the landing names `#start` is not one. */
const GIVES_WAY = "group-has-[div#start]/shell:hidden";

/** The header's two asks: Start Now solid, narrower on a phone so the wordmark fits, and from `md` the free first page; below it that is in the menu. */
export function HeaderCta(p: { words: CtaWords }): React.JSX.Element {
  const path = usePathname() ?? "";
  const owns = STARTS.some((prefix) => path.startsWith(prefix));
  const start = <ByPhase builtAt={p.words.builtAt} arms={p.words.start} />;
  return (
    <>
      <ToField className={SCAN}>{p.words.scan}</ToField>
      <Link href={path === "/" ? "#offer" : "/pricing#offer"} prefetch={false} className={`${CTA} ${UNPAID} ${owns ? GIVES_WAY : ""}`}>
        {start}
      </Link>
      {/* The page says what it asks: its price card is `#start`, a paid first page carries `data-paid`; CSS reads it, so nothing flickers. */}
      {owns && (
        <>
          <a href="#start" className={`${CTA} hidden group-has-[div#start]/shell:inline-flex`}>
            {start}
          </a>
          <Link href="/app" className={`${CTA} hidden group-has-[[data-paid]]/shell:inline-flex`}>
            {p.words.overview}
          </Link>
        </>
      )}
    </>
  );
}

/** Children only on the routes under one of `at`'s prefixes, or at exactly one of them. */
export function OnPaths(p: { at: readonly string[]; children: React.ReactNode }): React.JSX.Element | null {
  const path = usePathname() ?? "";
  return p.at.some((prefix) => path === prefix || (prefix.endsWith("/") && path.startsWith(prefix))) ? <>{p.children}</> : null;
}

/** The primary ink a header link takes on the page it names (boards PubLanding, AuthSignIn v36). */
const CURRENT = "text-primary";

/**
 * A header link that marks itself as the page the reader is on, with
 * `aria-current="page"` and the primary ink. `at` lists the addresses it
 * names: its own, and for *Sign in* the confirm step the boards mark too.
 */
export function NavLink(p: {
  href: string;
  at?: readonly string[];
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const current = (p.at ?? [p.href]).includes(usePathname() ?? "");
  const className = [p.className, current ? CURRENT : null].filter(Boolean).join(" ");
  return (
    // No prefetch: a static target's prefetch loads its page's script, which the landing's budget would carry.
    <Link href={p.href} prefetch={false} className={className === "" ? undefined : className} aria-current={current ? "page" : undefined}>
      {p.children}
    </Link>
  );
}

/**
 * The phone drawer's links. A link to a section of the page already open
 * scrolls it rather than loading a page, so nothing would close the drawer
 * over it: a followed link unchecks the drawer's toggle.
 */
export function DrawerLinks(p: { toggleId: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      className="contents"
      onClickCapture={(event) => {
        if (!(event.target instanceof Element) || event.target.closest("a, [data-to-field]") === null) return;
        const toggle = document.getElementById(p.toggleId);
        if (toggle instanceof HTMLInputElement) toggle.checked = false;
      }}
    >
      {p.children}
    </div>
  );
}

/**
 * The report address's copy control, where the route is a report and an
 * origin is bound to build one from — and nothing at all anywhere else.
 *
 * It stands in two places at two widths, so it draws its own wrapper: an
 * inline span in the bar from `sm`, a menu item in the phone menu below it.
 * The wrapper is this component's because the *absence* is too — a server
 * that wrapped a leaf which turned out to draw nothing would leave an empty
 * `<li>` in the menu on every screen that is not a report.
 */
export function HeaderCopyLink(p: {
  label: string;
  place: "bar" | "menu";
}): React.JSX.Element | null {
  const action = armHere(usePathname());
  if (action.kind !== "copy-link") return null;
  const control = <CopyLink canonicalUrl={action.canonicalUrl} label={p.label} />;
  return p.place === "menu" ? (
    <li>{control}</li>
  ) : (
    <span className="hidden sm:inline-flex">{control}</span>
  );
}

/** One question per document load, shared by the bar and the drawer: the
 *  guarded probe answers 2xx only to a verified session. */
let signedInOnce: Promise<boolean> | undefined;

function signedInHere(): Promise<boolean> {
  signedInOnce ??= fetch("/api/session", { redirect: "manual", cache: "no-store" }).then(
    (response) => response.ok,
    () => false,
  );
  return signedInOnce;
}

/**
 * The header's signed-in switch. The page is served static, and the session
 * cookie is `httpOnly`, so it paints signed out and asks once after paint.
 */
export function SignedIn(p: { out: ReactNode; in?: ReactNode }): React.JSX.Element {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    void signedInHere().then((answer) => {
      if (live) setSignedIn(answer);
    });
    return () => {
      live = false;
    };
  }, []);
  return <>{signedIn ? p.in : p.out}</>;
}
