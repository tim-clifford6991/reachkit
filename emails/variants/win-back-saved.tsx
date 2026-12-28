// The come-back mail with no offline page to show: a state of the `win-back` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("saved");

export default async function WinBackSavedMail() {
  return (await compose()).document;
}
