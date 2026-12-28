// A deleted account: a state of the `account` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("goodbye");

export default async function GoodbyeMail() {
  return (await compose()).document;
}
