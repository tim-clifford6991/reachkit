// The opening-day mail, sent on the first run after the launch's deploy.
import { previewDeadline } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewDeadline("open");

export default async function NurtureDeadlineOpenMail() {
  return (await compose()).document;
}
