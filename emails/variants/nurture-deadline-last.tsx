// The last-day mail, sent at 00:00 UTC on the launch's last day.
import { previewDeadline } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewDeadline("last");

export default async function NurtureDeadlineLastMail() {
  return (await compose()).document;
}
