// A payment for a deleted account, cancelled: a state of the `account` kind.
import { composePaidAgain } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composePaidAgain("closed");

export default async function ClosedPaymentMail() {
  return (await compose()).document;
}
