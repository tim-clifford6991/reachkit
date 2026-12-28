// A new site's first Monday mail: one page live, and visits that could not be read.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("first");

export default async function WeeklyFirstMail() {
  return (await compose()).document;
}
