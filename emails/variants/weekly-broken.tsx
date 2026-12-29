// The Monday mail while visitors cannot open the pages, and last week's pages could not be read.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("broken");

export default async function WeeklyBrokenMail() {
  return (await compose()).document;
}
