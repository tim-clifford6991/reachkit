// A completed payment by the reader of a free page: a state of the `magic-link` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("paid-page");

export default async function MagicLinkPaidPageMail() {
  return (await compose()).document;
}
