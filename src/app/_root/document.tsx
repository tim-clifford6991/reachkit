// src/app/_root/document.tsx
//
// BP-001 `## Module / boundary`: "`src/app/layout.tsx`" — the one root
// document every ReachKit-addressed surface renders inside. It was that
// file until issue 1514: a customer's hosted page states its own language
// on `<html>` and carries none of ReachKit's scripts, which only a root
// layout of its own can do, so `src/app` has one root layout per group and the two
// ReachKit groups, `(public)` and `(account)`, each render this document
// (as does `global-not-found.tsx`). A move between the two groups is a full
// page load, as Next makes any move between root layouts. It carries
// BP-018's theme and fonts and holds no product copy of its own (BP-018
// decision 2: "no component has a default string"): this file renders
// `{children}` and nothing else — no navigation, no heading, no string.
//
// Theme: `src/ui/theme.css` (WO-029) declares its three states against the
// bare `:root` selector — the browser's root element is `<html>`, so
// importing the stylesheet here *is* the whole attribute contract. WO-029
// wrote no toggle script, only the CSS selectors this layout does not
// duplicate: bare `:root` = light, `:root:not([data-theme="light"])` = the
// media-guarded dark state, `:root[data-theme="dark"]` = the explicit
// toggle. `data-theme` is set before paint by `THEME_SCRIPT` (#681), from
// the Light / Dark / System choice `src/app/_theme/ThemeToggle.tsx` stores;
// `system` sets none. The script is inline and carries no nonce: a nonce
// policy allows it by hash (`./csp.ts`), so this document reads no request.
//
// Fonts: `fontVariables` (`"rk-fonts"`, `src/ui/fonts.ts`) is the class
// `src/ui/type.css`'s `.rk-fonts` rule binds `--font-ui`/`--font-mono` on —
// `fonts.ts`'s own header: "the two files meet ... at the root layout".
// `fonts.ts` alone only loads the two families' `@font-face` bytes
// (side-effect imports); it does not itself bind the variable names, so
// `type.css` is imported here too, alongside `fonts.ts`, for the class to
// have a rule to match — WO-030's file plan: "Exports the two CSS variable
// names the root layout binds."
//
// Design system: `src/ui/tailwind.css` is what actually emits Tailwind's
// utilities and daisyUI's component classes (Tailwind 4 has no implicit
// entry point), and it declares the one daisyUI theme, `reachkit`. It is
// imported after `theme.css` so `:root`'s tokens exist before
// the daisyUI theme mapping that reads them, and before `type.css`, whose
// element rules are meant to win over the reset.
//
// URL state: `nuqs` (`docs/DESIGN.md`'s library list, 2026-09-20) reads and
// writes the query string of whichever route uses it — setup's step, and the
// month, day, tab and filters that follow. Its adapter has to sit above every
// route that calls `useQueryState`, and the root layout is the only element
// every ReachKit-addressed surface renders inside. It renders `{children}`
// and nothing of its own, so it adds no markup and no string.
//
// Layout tokens: `src/ui/theme.css` declares the approved set on `:root`,
// including the ladder's floor `--t-eyebrow` that conformance check 4 reads
// off every route's document (ADR-093; issues #62, #349). `layout.css` is
// imported beside it and now declares nothing — its four tokens moved or
// were resolved; see that file.
//
// The layout law itself: `src/ui/layout/surface.css` (issue #241) is what
// renders `Surface`'s `data-surface` and `data-arm-<band>` attributes — the
// centred column, the band's gutters and the arm's grid. Every route has a
// `Surface` root, so it is imported here for the same reason `layout.css`
// is: the one stylesheet every route shares. It carries its own `:root`
// block — the spacing steps and the two content measures it spends — and
// sits beside its neighbour rather than inside it, because that file is
// ADR-093's three tokens and nothing else.

import type React from "react";

import "@/ui/theme.css";
import "@/ui/tailwind.css";
import "@/ui/type.css";
import "@/ui/layout/layout.css";
import "@/ui/layout/surface.css";
import { fontVariables } from "@/ui/fonts";
import { THEME_SCRIPT } from "../_theme/theme";
import { Answers } from "../_toast/Answers";
import { NavigatedFlag } from "@/ui/navigated";
import { WebVitals } from "./web-vitals";

export default function ReachKitDocument({ children }: { children: React.ReactNode }): React.JSX.Element {
  // `suppressHydrationWarning`: the script sets `data-theme` on `<html>`
  // before React hydrates, which is the point, not a mismatch.
  return (
    <html
      lang="en"
      // A page with an offer bar keeps its height free at the foot, so the bar covers no content and no focus.
      className={`${fontVariables} has-[[data-offer-bar=all]]:scroll-pb-[var(--offer-bar-h)] has-[[data-offer-bar=all]]:pb-[var(--offer-bar-h)] max-md:has-[[data-offer-bar=phone]]:scroll-pb-[var(--offer-bar-h)] max-md:has-[[data-offer-bar=phone]]:pb-[var(--offer-bar-h)]`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {/* No `NuqsAdapter` here (#988). Only `(account)` routes hold URL
            state — the month, the day, the tab, the filters, the setup
            step — and only they call `useQueryState`, so the adapter is
            mounted in `(account)/layout.tsx`. Mounted on the document it
            cost every public route 17.8 kB of script for state that route
            has none of, which is one of the landing's own budget rows. */}
        {children}
        {/* SPEC §4/§7 (2026-09-20, #908): "every action answers", and the
            stack the answers land in — mounted once, here, because this is
            the one document every ReachKit-addressed surface renders
            inside. `_toast/Answers.tsx` holds the mount and says why it
            carries the one prop it does. Outside the adapter: it reads no
            URL state and holds none. */}
        <Answers />
        <NavigatedFlag />
        {/* Real visitors' load times; `(hosted)` has its own root layout, so a customer's page never carries it. */}
        <WebVitals />
      </body>
    </html>
  );
}
