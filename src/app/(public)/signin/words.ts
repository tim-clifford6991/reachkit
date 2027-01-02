// The sign-in screen's words, written on the server and handed to the form, so its bundle carries no copy registry.
import { copy, sentence } from "@/lib/presentation/copy";
import type { SignInState } from "./state";

export type SignInWords = ReturnType<typeof signInWords>;
export function signInWords() {
  return {
    heading: copy("signin.heading"),
    headingPaid: copy("signin.heading.paid"),
    headingCheckout: copy("signin.heading.checkout"),
    body: copy("signin.body"),
    linkOpen: copy("signin.link_open"),
    checkoutReturn: copy("signin.checkout_return"),
    checkoutPaid: copy("signin.checkout_paid"),
    checkoutPaidSite: copy("signin.checkout_paid.site"),
    fieldLabel: copy("signin.field.label"),
    placeholder: copy("signin.field.placeholder"),
    submit: copy("signin.submit.label"),
    new: copy("turn.signin"),
    // The one written line each answer reaches for; `none` is before any submission, when the screen answers nothing.
    answer: { none: undefined, invalid: copy("signin.address.invalid"), requested: copy("signin.link_requested"), blocked: undefined } satisfies Record<SignInState["answer"], string | undefined>,
    expiredHead: copy("signin.expired.head"),
    linkDead: copy("signin.link_dead"),
    expiredField: copy("signin.expired.field"),
    expiredSubmit: copy("signin.expired.submit"),
    blockedHead: copy("signin.blocked.head"),
    blockedLine: sentence("signin.blocked.line"),
    support: copy("chrome.footer.contact.address"),
    resend: copy("signin.sent.resend"),
    sentHead: copy("signin.sent.head"),
    sentTo: copy("signin.sent.to"),
    sentSubject: copy("signin.sent.subject"),
    subject: copy("mail.magicLink.subject"),
    sentUntil: copy("signin.sent.until"),
    untilTime: sentence("signin.sent.until.time"),
    sentTerms: copy("signin.sent.terms"),
  };
}
