// The same where the website was connected since the last mail: a state of the `draft-ready` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("first-connected");

export default async function DraftReadyFirstConnectedMail() {
  return (await compose()).document;
}
