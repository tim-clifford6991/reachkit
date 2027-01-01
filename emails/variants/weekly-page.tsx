// The Monday mail of a week in which only the pages total rose.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("page");

export default async function WeeklyPageMail() {
  return (await compose()).document;
}
