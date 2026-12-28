// The free first page's mails: the link asked for again after an opt-out.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("again");

export default async function FreePageAgainMail() {
  return (await compose()).document;
}
