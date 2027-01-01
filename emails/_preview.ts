// emails/_preview.ts — what every template in this directory renders.
//
// `npm run mail:preview` (`email dev`) serves one entry per file beside
// this one, and each of those files is four lines: it names its kind and
// returns the document below. The fixtures are
// `tests/mail/preview/kinds.ts`'s — the same literals
// `npm run mail:samples` writes to disk, so the mail the owner clicks
// through is no second rendering made for the browser.
//
// Nothing here reaches a vendor, a database or a clock.
import "./_env";
import type { ReactNode } from "react";
import type { MailKind } from "../src/lib/mail/kinds";

/** One kind of the register, as the React Email document a send renders. */
export async function previewDocument(kind: MailKind): Promise<ReactNode> {
  const { composeAnyKind } = await import("../tests/mail/preview/kinds");
  return (await composeAnyKind(kind)).document;
}
