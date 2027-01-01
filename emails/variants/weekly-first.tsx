// A new site's first Monday mail: one page live, and visits that could not be read.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("first");

export default async function WeeklyFirstMail() {
  return (await compose()).document;
}
