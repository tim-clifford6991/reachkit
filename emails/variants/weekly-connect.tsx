// The Monday mail while the website is not connected: the first page is written, and nothing has gone live.
import { previewWeek } from "../_preview";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => previewWeek("connect");

export default async function WeeklyConnectMail() {
  return (await compose()).document;
}
