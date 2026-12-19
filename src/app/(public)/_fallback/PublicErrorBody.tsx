// UI-SPEC S8 — what the public error screen draws (issue #372, #988).
//
// **An error boundary is a Client Component** — Next's requirement, not this
// screen's — and Next loads a route's error boundary eagerly, with the page
// it guards. So every stranger who successfully read the landing page was
// downloading this screen, and through it the `ErrorScreen` frame and `copy()`'s whole merged registry: the largest of #988's own
// rows, carried for a screen almost nobody is shown. `error.tsx` is now the
// boundary and nothing else, and imports this file dynamically — so the code
// arrives when a page beneath the boundary has actually thrown.
//
// It stays a Client Component, because it is rendered from one: a dynamic
// import does not cross back to the server.
//
// **It takes no props, and carries no ask**: if the site is failing, the scan
// may fail too, so the line says to try again and the header is the way on.
"use client";

import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { ErrorScreen } from "@/app/_fallback/Fallback";

/** S8 draws no line for the error page, so this key's sentence is drafted (12a). */
const LINE: CopyKey = "chrome.error.line";

const TEST_ID = "public-error";

export default function PublicErrorBody(): React.JSX.Element {
  return (
    <ErrorScreen line={<p>{copy(LINE)}</p>} testId={TEST_ID} />
  );
}
