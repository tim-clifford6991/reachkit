// The Monday mail of a week in which one page needs the customer.
import { composeWeekly } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeWeekly("waits");

export default async function WeeklyWaitsMail() {
  return (await compose()).document;
}
