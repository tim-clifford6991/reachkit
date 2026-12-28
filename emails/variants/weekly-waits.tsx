// The Monday mail of a week in which one page needs the customer.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("waits");

export default async function WeeklyWaitsMail() {
  return (await compose()).document;
}
