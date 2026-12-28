// The free first page's mails: the checkout was left.
import { composeFlow } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeFlow("checkout");

export default async function FreePageCheckoutMail() {
  return (await compose()).document;
}
