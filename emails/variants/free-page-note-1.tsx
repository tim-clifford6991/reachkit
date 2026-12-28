// The free first page's mails: the first note.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("note-1");

export default async function FreePageNote1Mail() {
  return (await compose()).document;
}
