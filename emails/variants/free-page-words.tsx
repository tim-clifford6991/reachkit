// The free first page's mails: the page is ready, written from the visitor's own words.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("words");

export default async function FreePageWordsMail() {
  return (await compose()).document;
}
