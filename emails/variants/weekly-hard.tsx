// The Monday mail of a hard week: no total rose, no page went live, and fewer than seven pages are planned.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("hard");

export default async function WeeklyHardMail() {
  return (await compose()).document;
}
