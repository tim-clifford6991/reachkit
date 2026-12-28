// The free first page's mails: the website left nothing to write: one thing they offer.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("ask-more");

export default async function FreePageAskMoreMail() {
  return (await compose()).document;
}
