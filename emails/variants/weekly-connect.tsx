// The Monday mail while the website is not connected: the first page is written, and nothing has gone live.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("connect");

export default async function WeeklyConnectMail() {
  return (await compose()).document;
}
