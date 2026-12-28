// A completed payment: a state of the `magic-link` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("paid");

export default async function MagicLinkPaidMail() {
  return (await compose()).document;
}
