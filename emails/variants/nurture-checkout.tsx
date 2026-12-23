// An opened and unpaid Checkout's own mail, outside the three notes: a state of the `nurture` kind.
import { composeCheckout } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeCheckout();

export default async function NurtureCheckoutMail() {
  return (await compose()).document;
}
