// The free first page's mails: the website could not be read: what do you sell.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("ask");

export default async function FreePageAskMail() {
  return (await compose()).document;
}
