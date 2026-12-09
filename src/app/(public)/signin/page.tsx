// SPEC §3 — the sign-in route: its `<head>`, and the screen's words written
// here on the server and handed to the form, so its bundle carries no copy
// registry.
//
// **`noindex`, from the table** (`_seo/routes.ts`): a sign-in form has
// nothing to rank and is the one public screen whose job is to hand out a
// credential by mail. It stays reachable and linked from every public
// header, and is left out of the index on purpose.
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { copy, sentence } from "@/lib/presentation/copy";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { SignInFallback, SignInForm } from "./form";
import type { SignInState } from "./state";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.signin);

export type SignInWords = ReturnType<typeof signInWords>;
function signInWords() {
  return {
    heading: copy("signin.heading"),
    body: copy("signin.body"),
    linkOpen: copy("signin.link_open"),
    checkoutReturn: copy("signin.checkout_return"),
    checkoutPaid: copy("signin.checkout_paid"),
    fieldLabel: copy("signin.field.label"),
    placeholder: copy("signin.field.placeholder"),
    submit: copy("signin.submit.label"),
    new: copy("signin.new"),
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

// Prerendered: the query is read in the browser, so the form arm is the first paint and a marked link's arm follows on hydration.
export default function SignInPage(): React.JSX.Element {
  const words = signInWords();
  return (
    <Suspense fallback={<SignInFallback words={words} />}>
      <SignInForm words={words} />
    </Suspense>
  );
}
