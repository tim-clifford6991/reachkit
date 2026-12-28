// UI-SPEC S8 — the public not-found screen. src/app/(public)/not-found.tsx
//
// The `(public)` group's own `notFound()` boundary. It renders inside `(public)/layout.tsx`, so the
// header and footer are already around it: the way out of a 404 on a public address is the same
// chrome every other public page carries, and this file adds none of its own.
//
// The ask is the Score Teaser: its own scan field, and Start beside it.
//
// A Server Component: it reads no session, no cookie and no store.
import type React from "react";
import { flowOpen } from "@/lib/free-page/turn";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { AddressLine } from "@/app/_fallback/AddressLine";
import { NotFoundScreen } from "@/app/_fallback/Fallback";
import { ScoreTeaser } from "./_offer/asks";

/** S8's own line, and the shape of a report address it names. */
const LINE: CopyKey = "chrome.notfound.line";
const ADDRESS: CopyKey = "chrome.notfound.address";
/** The board's own first line. */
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
        line={
          <>
            {/* What probably happened, then where reports live. Two lines is what the quiet shape
                allows, and the second is the one S8 wrote — a visitor who mistyped a report address
                is still being told the shape of a right one. */}
            <p>{copy(WHY)}</p>
            {/* Once no address makes a report, its shape is no way on. */}
            {flowOpen() ? null : <AddressLine copyKey={LINE} address={copy(ADDRESS)} />}
          </>
        }
        wide
        action={<ScoreTeaser />}
        testId={TEST_ID}
      />
    </>
  );
}
