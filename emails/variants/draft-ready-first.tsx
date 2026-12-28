// The first page ready, with what the first check found: a state of the `draft-ready` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("first");

export default async function DraftReadyFirstMail() {
  return (await compose()).document;
}
