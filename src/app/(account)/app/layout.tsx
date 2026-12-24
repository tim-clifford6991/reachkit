// SPEC §4 — the gate every /app screen passes before the signed-in frame draws.
//
// **2026-09-20 (#908, issue 912): the frame paints before any of it is
// read.** SPEC §4 — "No loading screens in the app: a route paints its
// shell and daisyUI `skeleton` placeholders at once and fills in."
//
// This layout awaits the session gate and the request's nonce, and nothing
// else. Every part with a query behind it is a child of its own
// `<Suspense>` boundary (`_shell/slots.tsx`), so the drawer, the brand, the
// three menu items and the content well are in the **first server
// response** and each part lands as it resolves. The shell is still read
// once — `readShell` is `React.cache`d, so the slots share one query.
//
// The CSP nonce is read the way the root layout reads it (#331): off the
// policy `src/middleware.ts` forwarded on this request.
import type React from "react";
import { Frame } from "./_shell/Frame";
import { cspNonce } from "./_shell/nonce";
import { LeavingFrame } from "./_shell/LeavingFrame";
import { requireSetUpAccount, unfinishedAccount } from "./_session/account";
import { readingShell } from "./_shell/slots";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  // The setup gate above let this path through unfinished, and the shell has no website to state yet.
  if ((await unfinishedAccount()) !== null) return <LeavingFrame>{children}</LeavingFrame>;

  // **The only two reads this layout waits for** (issue 912).
  //
  // `requireSetUpAccount` is the gate: one signed cookie and one `sites`
  // row, and it decides whether a stranger should be looking at this frame
  // at all. Suspending it would stream a signed-in shell and redirect
  // afterwards — the right answer arriving after the wrong picture.
  // `cspNonce` is a header on this request, not a query.
  //
  // Everything else the shell draws is a `_shell/slots.tsx` child behind a
  // boundary of its own, so the frame below is in the first server
  // response and each part lands as it resolves. That is the gap the old
  // `app/loading.tsx` documented and could not close: a `loading.js` never
  // covers its own layout's reads.
  const [, nonce] = await Promise.all([requireSetUpAccount(), cspNonce()]);
  // **The one shell read, started here and never awaited here.** Every slot
  // below takes this same promise, so the six of them are one query as a
  // fact rather than as a hope about `React.cache`'s scope.
  const shell = readingShell();

  return <Frame nonce={nonce} shell={shell}>{children}</Frame>;
}
