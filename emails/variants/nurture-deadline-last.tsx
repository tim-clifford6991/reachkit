// The last-day mail, sent at 00:00 UTC on the launch's last day.
import { previewDeadline } from "../_preview";

export default async function NurtureDeadlineLastMail() {
  return previewDeadline("last");
}
