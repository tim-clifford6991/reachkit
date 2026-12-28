// A second payment beside a running plan they had cancelled: a state of the `account` kind.
import { composePaidAgain } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composePaidAgain("second");

export default async function SecondPaymentMail() {
  return (await compose()).document;
}
