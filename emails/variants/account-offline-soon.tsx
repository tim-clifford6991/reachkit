// The reminder a week before the pages go offline: a state of the `account` kind.
import { composeLeaving } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeLeaving("offline-soon");

export default async function OfflineSoonMail() {
  return (await compose()).document;
}
