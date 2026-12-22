// src/lib/account/identity/index.ts — BUILD §13, §4.7
//
// The identity module's one door: the link, the session, and the address a
// customer signs in with — all three on Supabase Auth since #468.
export {
  CHECKOUT_RETURN_PATH,
  CHECKOUT_SESSION_PLACEHOLDER,
  CHECKOUT_SESSION_QUERY_KEY,
  CONFIRM_PATH,
  SIGNIN_PATH,
  checkoutSignInPath,
  confirmLinkPath,
  deadLinkPath,
  isAuthCookieName,
  type ConfirmType,
} from "./addresses";
export {
  identityAuth,
  setIdentityAuth,
  type CookieIO,
  type CookieToSet,
  type IdentityAuth,
} from "./auth";
export { issueLink, redeemLink } from "./links";
export { DEAD_LINK_KEY, type IssuedLink, type RedeemedLink } from "./outcomes";
export {
  currentAccount,
  currentSession,
  pageAccount,
  pageSession,
  requestCookieIO,
  signOut,
  signOutEverywhere,
  type Session,
  type SessionAccount,
} from "./session";
export {
  ACCOUNT_NOTE_KEYS,
  accountCard,
  beginEmailChange,
  cancelEmailChange,
  type AccountCard,
  type BeginEmailChange,
} from "./email-change";
export { identityStore, setIdentityStore, type IdentityStore, type LinkPurpose } from "./store";
