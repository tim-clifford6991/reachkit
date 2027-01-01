// UI-SPEC S8 — the public not-found screen. src/app/(public)/not-found.tsx
//
// The `(public)` group's own `notFound()` boundary. It renders inside `(public)/layout.tsx`, so the
// header and footer are already around it: the way out of a 404 on a public address is the same
// chrome every other public page carries, and this file adds none of its own.
//
// The ask is the Score Teaser: its own website field, and Start beside it.
//
// A Server Component: it reads no session, no cookie and no store.
import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { NotFoundScreen } from "@/app/_fallback/Fallback";
import { ScoreTeaser } from "./_offer/asks";

/** The board's own first line: what probably happened. */
const WHY: CopyKey = "chrome.notfound.line.why";

/** Next reads no `metadata` export from a `not-found.tsx`, so the screen names its own `<title>`,
 * which React places in the head. */
const TITLE: CopyKey = "meta.notfound.title";

/** A test hook, never a sentence — bound to a name for the same reason every other test id in
 * `src/app/**` is. */
const TEST_ID = "public-not-found";

export default function PublicNotFound(): React.JSX.Element {
  return (
    <>
      <title>{copy(TITLE)}</title>
      <NotFoundScreen
        line={<p>{copy(WHY)}</p>}
        wide
        action={<ScoreTeaser />}
        testId={TEST_ID}
      />
    </>
  );
}
