// The free first page's mails: the second note.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("note-2");

export default async function FreePageNote2Mail() {
  return (await compose()).document;
}
