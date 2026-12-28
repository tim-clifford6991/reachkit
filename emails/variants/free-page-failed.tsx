// The free first page's mails: no page could be written.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("failed");

export default async function FreePageFailedMail() {
  return (await compose()).document;
}
