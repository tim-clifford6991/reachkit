// The first page written before the website is connected: a state of the `draft-ready` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("first-waiting");

export default async function DraftReadyFirstWaitingMail() {
  return (await compose()).document;
}
