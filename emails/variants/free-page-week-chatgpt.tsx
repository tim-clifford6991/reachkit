// The free first page's mails: a week after the notes: what ChatGPT said.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("week-chatgpt");

export default async function FreePageWeekChatgptMail() {
  return (await compose()).document;
}
