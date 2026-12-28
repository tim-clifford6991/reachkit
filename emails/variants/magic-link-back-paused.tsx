// The same for a customer who had turned publishing off: a state of the `magic-link` kind.
import { composePaidAgain } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composePaidAgain("paused");

export default async function PausedAccountBackMail() {
  return (await compose()).document;
}
