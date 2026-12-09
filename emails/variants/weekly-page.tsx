// The Monday mail of a week in which only the pages total rose.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("page");

export default async function WeeklyPageMail() {
  return (await compose()).document;
}
