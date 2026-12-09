// A new site's first Monday mail, before its address is connected — a state of the `weekly` kind, not a kind of its own.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("first");

export default async function WeeklyFirstMail() {
  return (await compose()).document;
}
