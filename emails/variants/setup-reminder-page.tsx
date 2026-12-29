// Setup unfinished, bought from a free page: a state of the `setup-reminder` kind.
import { composeDayOne } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeDayOne("remind-page");

export default async function SetupReminderPageMail() {
  return (await compose()).document;
}
