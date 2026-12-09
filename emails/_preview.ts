// emails/_preview.ts — what every template in this directory renders.
//
// `npm run mail:preview` (`email dev`) serves one entry per file beside
// this one, and each of those files is four lines: it names its kind and
// returns the document below. The fixtures are
// `tests/mail/preview/kinds.ts`'s — the same literals `preview.test.ts`
// asserts against and `npm run mail:samples` writes to disk — so the mail
// the owner clicks through is the mail CI checked, rather than a second
// rendering made for the browser (#934, on #339's argument).
//
// Nothing here reaches a vendor, a database or a clock.
import "./_env";
import type { ReactNode } from "react";
import type { MailKind } from "../src/lib/mail/kinds";
import type { PreviewMail } from "../tests/mail/preview/kinds";

/** One kind of the register, as the React Email document a send renders. */
export async function previewDocument(kind: MailKind): Promise<ReactNode> {
  const { composeAnyKind } = await import("../tests/mail/preview/kinds");
  return (await composeAnyKind(kind)).document;
}

/** The Monday mail on a week nothing could be measured in — a second state
 *  of the `weekly` kind above, not a kind of its own, which is why it
 *  lives in `variants/` exactly as `mail:samples` files it. */
export async function previewUnmeasuredWeek(): Promise<PreviewMail> {
  const { composeUnmeasuredWeek } = await import("../tests/mail/preview/kinds");
  return composeUnmeasuredWeek();
}

/** One of the Monday mail's sample weeks — a state of the `weekly` kind above, filed in `variants/`. */
export async function previewWeek(week: "page" | "hard" | "first"): Promise<PreviewMail> {
  const { composeWeekly } = await import("../tests/mail/preview/kinds");
  return composeWeekly(week);
}

/** A launch deadline mail: a state of the `nurture` kind above, filed in `variants/`. */
export async function previewDeadline(mail: "open" | "three" | "last"): Promise<PreviewMail> {
  const { composeDeadline } = await import("../tests/mail/preview/kinds");
  return composeDeadline(mail);
}

/** A lead's follow-up note: a state of the `nurture` kind above, filed in `variants/`. */
export async function previewNurture(touch: 2 | 3): Promise<PreviewMail> {
  const { composeNurture } = await import("../tests/mail/preview/kinds");
  return composeNurture(touch);
}
