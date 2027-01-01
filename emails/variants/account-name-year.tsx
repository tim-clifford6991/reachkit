// The customer's bank wants the yearly charge for their name confirmed: a state of the `account` kind.
import { composeNameYear } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = composeNameYear;

export default async function AccountNameYearMail() {
  return (await compose()).document;
}
