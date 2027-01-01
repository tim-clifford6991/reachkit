// The 72-hours-left mail, sent at 00:00 UTC three days before the launch ends.
import { composeDeadline } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDeadline("three");

export default async function NurtureDeadlineThreeMail() {
  return (await compose()).document;
}
