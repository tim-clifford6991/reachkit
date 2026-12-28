// The free first page's mails: the second note, with a question the page's own screen does not show.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("note-2-later");

export default async function FreePageNote2LaterMail() {
  return (await compose()).document;
}
