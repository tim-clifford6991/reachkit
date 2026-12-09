// The Monday mail on a week nothing could be measured in — a second state
// of the `weekly` kind, not a kind of its own (#934).
import { previewUnmeasuredWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewUnmeasuredWeek();

export default async function WeeklyUnmeasuredMail() {
  return (await compose()).document;
}
