// The opening-day mail, sent on the first run after the launch's deploy.
import { previewDeadline } from "../_preview";

export default async function NurtureDeadlineOpenMail() {
  return previewDeadline("open");
}
