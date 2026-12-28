// An ended or unpaid account a new payment brought back: a state of the `magic-link` kind.
import { composePaidAgain } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composePaidAgain("ended");

export default async function AccountBackMail() {
  return (await compose()).document;
}
