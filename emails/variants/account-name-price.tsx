// A customer's name costs more to renew than we charge unasked: a state of the `account` kind.
import { composeNamePrice } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = composeNamePrice;

export default async function AccountNamePriceMail() {
  return (await compose()).document;
}
