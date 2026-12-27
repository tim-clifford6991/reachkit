// The free first page's mails: the launch price's last day.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("deadline");

export default async function FreePageDeadlineMail() {
  return (await compose()).document;
}
