// The free page its buyer read before paying, now with a go-live time: a state of the `draft-ready` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("first-read");

export default async function DraftReadyFirstReadMail() {
  return (await compose()).document;
}
