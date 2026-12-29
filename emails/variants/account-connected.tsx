// The website connected while the first page waits: a state of the `account` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("connected");

export default async function AccountConnectedMail() {
  return (await compose()).document;
}
