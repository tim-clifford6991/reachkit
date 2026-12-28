// The free first page's mails: the page is ready.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("page");

export default async function FreePagePageMail() {
  return (await compose()).document;
}
