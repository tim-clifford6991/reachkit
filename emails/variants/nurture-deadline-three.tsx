// The 72-hours-left mail, sent at 00:00 UTC three days before the launch ends.
import { previewDeadline } from "../_preview";

export default async function NurtureDeadlineThreeMail() {
  return previewDeadline("three");
}
