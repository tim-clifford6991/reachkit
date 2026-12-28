// The first check ended with no first page to come: a state of the `account` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("found");

export default async function AccountSetupDoneMail() {
  return (await compose()).document;
}
