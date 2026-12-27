// The free first page's mails: the third note.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("note-3");

export default async function FreePageNote3Mail() {
  return (await compose()).document;
}
