// The same before the website is connected, so no page has a day: a state of the `account` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("found-waiting");

export default async function AccountSetupDoneWaitingMail() {
  return (await compose()).document;
}
