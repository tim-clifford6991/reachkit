// Access has ended with pages hosted: a state of the `account` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("ended");

export default async function AccessEndedMail() {
  return (await compose()).document;
}
