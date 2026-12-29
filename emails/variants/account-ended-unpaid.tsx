// Access has ended because the last payment failed: a state of the `account` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("ended-unpaid");

export default async function AccessEndedUnpaidMail() {
  return (await compose()).document;
}
