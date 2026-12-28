// The free first page's mails: a later week: are these facts still right.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("week-facts");

export default async function FreePageWeekFactsMail() {
  return (await compose()).document;
}
