// Access has ended with no page hosted: a state of the `cancellation` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("ended-no-pages");

export default async function EndedWithoutPagesMail() {
  return (await compose()).document;
}
