// UI-SPEC §4 rule 3 — the report address, while the server is still reading.
// src/app/(public)/scan/[domain]/loading.tsx
//
// `/scan/{domain}` resolves an address before it can draw anything: it
// reads the stored report, the scan in flight, the cooldown and the removal
// list (`_address/resolve.ts`), and until that read returns the visitor has
// a blank document. This is the Suspense fallback Next mounts in its place
// (`loading.md`: "an instant loading state from the server while the
// content of a route segment streams in").
//
// It renders inside `(public)/layout.tsx`, so ruling 3a's header and footer
// are already around it and this file adds none of its own — the same
// arrangement `not-found.tsx` beside it relies on.
//
// **It is the shape of the report's first screen** (DESIGN *Report fills in
// as it runs*): the header row, the title, the score strip, then the free
// page, the list, the tiles and the price on `first-screen.tsx`'s grid, as
// daisyUI `skeleton` boxes. Boxes only: no words, each `aria-hidden`, and
// the region announces the wait once. The address may resolve to one of the six short arms
// instead; the report is the arm a shared address most often is.
//
// **It is a screen root, and declares its arms.** The route's seven arms
// each declare their own `Surface` in `_address/view.tsx` rather than
// sharing one from the page, so the fallback that stands in for them must
// bring its own or the document would have none (ADR-093 decision 6; the
// sweep asserts exactly one `[data-surface]` per document). The arms are
// the report's own.
//
// **What this costs, stated rather than discovered.** A `loading.tsx`
// makes the response stream, and a streamed response has already sent its
// headers — "the status code of the response cannot be updated"
// (`loading.md`, "Status Codes"). Nothing on this route sets one: the two
// statuses it owes are set before the page is ever entered — a removed
// domain's `410` is `src/middleware.ts`'s rewrite to a route handler
// (issue #104, because a `page.tsx` cannot set a status), and the canonical
// `308` is a `permanentRedirect` that runs before the first `await`. So the
// stream costs this route no status it was setting.
//
// A Server Component: it reads no session, no cookie and no store.
import type React from "react";
import { Surface } from "@/ui/layout";
import type { Arm, Band } from "@/ui/layout";
import { SKELETON_EXIT, ViewTransition } from "@/ui/motion";

const ARMS = {
  compact: { kind: "columns", count: 1 },
  medium: { kind: "columns", count: 2 },
  wide: { kind: "same-as-below" },
} as const satisfies Record<Band, Arm>;

const TEST_ID = "report-waiting";

function Box(p: { className: string }): React.JSX.Element {
  return <div className={`skeleton ${p.className}`} aria-hidden />;
}

export default function ReportLoading(): React.JSX.Element {
  return (
    <Surface arms={ARMS}>
      <main className="col-span-full grid grid-cols-subgrid">
        {/* The Suspense reveal (#1065): when the address resolves, the
            boxes leave and the page cross-fades to the arm that arrived. */}
        <ViewTransition {...SKELETON_EXIT}>
          <div
            className="col-span-full grid grid-cols-subgrid gap-y-5"
            role="status"
            aria-busy="true"
            data-waiting=""
            data-testid={TEST_ID}
          >
            <div className="col-span-full flex items-center gap-4">
              <Box className="size-8 rounded-full" />
              <Box className="h-5 w-40" />
              <Box className="ms-auto h-6 w-16" />
            </div>
            <Box className="col-span-full h-10 w-96 max-w-full" />
            <Box className="col-span-full h-24" />
            <div className="col-span-full grid min-w-0 gap-5 md:grid-cols-2 md:[grid-template-areas:'page_price'_'list_list'_'tiles_tiles'] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,23rem)] xl:[grid-template-areas:'page_list_price'_'tiles_tiles_price']">
              <Box className="h-72 md:[grid-area:page]" />
              <Box className="h-64 md:[grid-area:list]" />
              <div className="grid grid-cols-2 gap-3 md:[grid-area:tiles] xl:grid-cols-4">
                <Box className="h-24" />
                <Box className="h-24" />
                <Box className="h-24" />
                <Box className="h-24" />
              </div>
              <Box className="h-80 md:[grid-area:price]" />
            </div>
          </div>
        </ViewTransition>
      </main>
    </Surface>
  );
}
