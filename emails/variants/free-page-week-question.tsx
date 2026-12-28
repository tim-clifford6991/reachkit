// The free first page's mails: a later week: one more question the website can answer.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("week-question");

export default async function FreePageWeekQuestionMail() {
  return (await compose()).document;
}
