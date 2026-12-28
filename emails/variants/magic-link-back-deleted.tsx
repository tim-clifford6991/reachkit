// A deleted account a new payment brought back: a state of the `magic-link` kind.
import { composePaidAgain } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composePaidAgain("deleted");

export default async function DeletedAccountBackMail() {
  return (await compose()).document;
}
