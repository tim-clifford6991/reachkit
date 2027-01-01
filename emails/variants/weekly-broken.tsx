// The Monday mail while visitors cannot open the pages, and last week's pages could not be read.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("broken");

export default async function WeeklyBrokenMail() {
  return (await compose()).document;
}
