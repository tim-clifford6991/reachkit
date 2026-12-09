// A follow-up whose report had a Checkout opened and not paid: that reason in place of the touch's own, a state of the `nurture` kind.
import { NOTE_FACTS, composeNurture } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeNurture(2, { ...NOTE_FACTS, checkout: true });

export default async function NurtureCheckoutMail() {
  return (await compose()).document;
}
