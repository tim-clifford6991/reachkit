// BUILD §4.7 — what the account card's email-change form and its Server Function share: a `"use server"` module may
// export only async functions.

/** The native `name` on the one field. Internal, not a sentence: it is a wire name a browser puts
 * in `FormData`, which is why `Input` takes a `name` prop at all. */
export const NEW_EMAIL_FIELD = "new_email";

/** The address change's refusals, as the keys identity itself returns. The union is
 * `BeginEmailChange`'s own `lineKey`s — not a second list — so a further refusal in the engine is a
 * compile error on this screen rather than a silent fall-through to nothing. */
export type EmailChangeRefusal =
  | "settings.account.email-in-use"
  | "settings.account.email-invalid"
  | "setup.connect.send.limited"
  | "settings.account.email-change-unavailable";

