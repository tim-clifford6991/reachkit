// SPEC §3, boards AuthSignIn, AuthCheckEmail, AuthExpired — the sign-in screen.
//
// One centred column with three arms — the request form, the answered arm,
// the dead-link arm — between the public header and footer. No password
// field, no social sign-in, no account control. Its words arrive written
// from `page.tsx`, so the copy registry stays out of the browser.
"use client";

import Link from "next/link";
import { CircleAlert, Clock, MailX, Send } from "lucide-react";
import { Suspense, useActionState, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { Surface } from "@/ui/layout";
import { fill } from "@/lib/presentation/copy/fill";
import { CHECKOUT_MARKER, DEAD_LINK_MARKER, FROM_QUERY_KEY, LINK_OPEN_MARKER, LINK_QUERY_KEY, PAID_MARKER, type SignInArrival } from "@/lib/account/identity/addresses";
import { SIGNIN_LINK_REUSE_MIN, SIGNIN_LINK_TTL_H } from "@/lib/config/constants";
import { FIELD_SECTION_ID } from "../_landing/sections";
import { sendLink } from "./actions";
import { EMAIL_FIELD, SIGN_IN_INITIAL, type SignInState } from "./state";
import type { SignInWords } from "./words";

/** The autofill token and the keyboard the field asks for. */
const EMAIL_HINT = "email";

const SECTION = "px-4 pt-10 pb-14 sm:px-6 sm:pt-18 sm:pb-22";
const COLUMN = "mx-auto flex w-full min-w-0 max-w-120 flex-col gap-6";
const LEAD = "text-base-content/80 sm:text-lg";
const QUIET = "text-base-content/70";
const CARD = "card border border-base-300 bg-base-100 shadow-(--shadow-card) flex flex-col";
const FACT = "flex flex-col gap-0.5 py-3";
const SUBMIT =
  "btn btn-primary btn-block h-11 text-(length:--t-body) disabled:border-primary disabled:bg-primary disabled:text-primary-content disabled:opacity-75";
const MARK = "grid size-11 flex-none place-items-center rounded-box";
const ICON = { size: 24, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The clock the copy is written in; the zone is left to the reader's browser. */
const TIME_LOCALE = "en-US";
const MS_PER_HOUR = 3_600_000;
const clock = (at: number): string => new Intl.DateTimeFormat(TIME_LOCALE, { hour: "numeric", minute: "2-digit" }).format(at);
const subscribeNever = () => () => {};

/** When the link surely still works, as a link asked for again may be the last one; written only once the browser runs: a server render cannot know the reader's zone. */
function useLinkEnd(sentAt: number | undefined): string | undefined {
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!inBrowser || sentAt === undefined) return undefined;
  return clock(sentAt + (SIGNIN_LINK_TTL_H - SIGNIN_LINK_REUSE_MIN / 60) * MS_PER_HOUR);
}

/** A link here with no query clears the dead-link marker; `src/middleware.ts` redirects to the same path. */
const SIGN_IN_PATH = "/signin";

/** An address from before the fixed arrival pages, still in a mail or an open tab: the same arrival, read in the browser. */
function arrivalOfQuery(query: Pick<URLSearchParams, "get">): SignInArrival | undefined {
  const link = query.get(LINK_QUERY_KEY);
  const from = query.get(FROM_QUERY_KEY);
  if (link === DEAD_LINK_MARKER) return "expired";
  if (link === LINK_OPEN_MARKER) return "open";
  if (from === PAID_MARKER) return "paid";
  return from === CHECKOUT_MARKER ? "checkout" : undefined;
}

type ScreenProps = {
  words: SignInWords;
  state: SignInState;
  formAction: (form: FormData) => void;
  pending: boolean;
  typed: string | undefined;
  setTyped: (typed: string) => void;
};

export function SignInForm(props: { words: SignInWords; arrival?: SignInArrival }): React.JSX.Element {
  // Above the boundary, so a post sent before any script runs finds its answer in the same place.
  const [state, formAction, pending] = useActionState(sendLink, SIGN_IN_INITIAL);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const screen: ScreenProps = { words: props.words, state, formAction, pending, typed, setTyped };
  if (props.arrival !== undefined) return <SignInScreen {...screen} arrival={props.arrival} />;
  // Bare `/signin` prerenders as the plain request form; an old query address switches on hydration.
  return (
    <Suspense fallback={<SignInScreen {...screen} arrival={undefined} />}>
      <WithQuery {...screen} />
    </Suspense>
  );
}

function WithQuery(props: ScreenProps): React.JSX.Element {
  return <SignInScreen {...props} arrival={arrivalOfQuery(useSearchParams())} />;
}

function SignInScreen(props: ScreenProps & { arrival: SignInArrival | undefined }): React.JSX.Element {
  const { arrival, words: w, state, formAction, pending, typed, setTyped } = props;

  // What is in the field wins while they are typing; what the action carried back stands in before that.
  const value = typed ?? state.value;

  const deadLink = arrival === "expired";
  const fromCheckout = arrival === "checkout";
  const fromPaid = arrival === "paid";
  const afterPayment = fromCheckout || fromPaid;
  // The payment's own address, so a buyer who mistyped is not sent back to the offer; a full load, which empties the form.
  const askAgain = afterPayment ? `${SIGN_IN_PATH}/${arrival}` : SIGN_IN_PATH;
  const linkOpen = arrival === "open";
  // A reader holding a dead link typed nothing here, so the field never echoes an address they did not enter.
  const fieldValue = deadLink ? (typed ?? "") : value;
  const answer = w.answer[state.answer];
  // Every well-formed address gets the answered arm and the same line, whether or not it has an account (SPEC §3).
  const answered = state.answer === "requested";
  const until = useLinkEnd(state.sentAt);
  const refused = answer !== undefined && !answered;

  /** The one form, under whichever words the arm uses: the same door, however the reader arrived. */
  function askForLink(label: string, submit: string): React.JSX.Element {
    return (
      // `noValidate`: a malformed address gets the product's own sentence, not the browser's bubble.
      <form action={formAction} className={`${CARD} gap-4 p-6`} noValidate>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{label}</span>
          <input
            type="email"
            autoComplete={EMAIL_HINT}
            inputMode={EMAIL_HINT}
            placeholder={w.placeholder}
            className={refused ? "input input-error h-11 w-full" : "input h-11 w-full"}
            name={EMAIL_FIELD}
            value={fieldValue}
            onChange={(e) => setTyped(e.target.value)}
            aria-invalid={refused || undefined}
          />
        </label>
        {refused ? (
          <p className="flex items-start gap-2 text-sm text-error" aria-live="polite">
            <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 flex-none" aria-hidden />
            {answer}
          </p>
        ) : null}
        {/* While it sends, the button stays the primary, faded, as the board draws it; daisyUI's disabled grey reads as broken. */}
        <button type="submit" className={SUBMIT} disabled={pending} aria-busy={pending || undefined}>
          {pending ? <span className="loading loading-spinner loading-sm" aria-hidden /> : null}
          {submit}
        </button>
      </form>
    );
  }

  return (
    <Surface
      arms={{
        compact: { kind: "declared", note: "one centred column: the heading, one line and one card" },
        medium: { kind: "same-as-below" },
        wide: { kind: "same-as-below" },
      }}
    >
      {/* `data-paid`: the chrome drops the banner, the scan and Start for someone who has paid. */}
      <main className={SECTION} data-paid={afterPayment || undefined}>
        <div className={COLUMN}>
          {/* The action's answer before the arrival: a Server Action leaves the URL, so an expired arrival stays expired after a submit. */}
          {state.answer === "blocked" ? (
            <>
              <span className={`${MARK} bg-(--warn-bg) text-warning`} data-tone="warning">
                <MailX {...ICON} />
              </span>
              <h1 className="t-hero">{w.blockedHead}</h1>
              <p role="status" aria-live="polite" className={`${LEAD} wrap-break-word`}>
                {fill(w.blockedLine, { email: value.trim(), support: w.support })}
              </p>
              <a href={askAgain} className="btn btn-soft btn-primary h-11 self-start border-transparent text-(length:--t-body)">
                {w.resend}
              </a>
            </>
          ) : answered ? (
            <>
              <span className={`${MARK} bg-(--ok-bg) text-success`} data-tone="ok" data-testid="signin-chip">
                <Send {...ICON} />
              </span>
              <h1 className="t-hero">{w.sentHead}</h1>
              <p role="status" aria-live="polite" className={LEAD}>
                {answer}
              </p>
              {/* The address is the one they typed, echoed back, never one this screen looked up. */}
              <div className={`${CARD} divide-y divide-base-300 px-6 py-5`} data-testid="signin-sent-facts">
                <p className={FACT}>
                  <span className={`text-sm ${QUIET}`}>{w.sentTo}</span>
                  <span className="num break-all">{value}</span>
                </p>
                <p className={FACT}>
                  <span className={`text-sm ${QUIET}`}>{w.sentSubject}</span>
                  <strong>{w.subject}</strong>
                </p>
                <p className={FACT}>
                  <span className={`text-sm ${QUIET}`}>{w.sentUntil}</span>
                  {/* Written by the reader's browser: blank on a server render, never a guessed zone. */}
                  <span>{until ? fill(w.untilTime, { time: until }) : null}</span>
                </p>
              </div>
              <p className={`text-sm ${QUIET}`}>{w.sentTerms}</p>
              <a href={askAgain} className="btn btn-soft btn-primary h-11 self-start border-transparent text-(length:--t-body)">
                {w.resend}
              </a>
            </>
          ) : deadLink ? (
            <>
              <span className={`${MARK} bg-(--warn-bg) text-warning`} data-tone="warning">
                <Clock {...ICON} />
              </span>
              <h1 className="t-hero">{w.expiredHead}</h1>
              <p className={LEAD}>{w.linkDead}</p>
              {askForLink(w.expiredField, w.expiredSubmit)}
            </>
          ) : (
            <>
              <h1 className="t-hero">{fromPaid ? w.headingPaid : fromCheckout ? w.headingCheckout : w.heading}</h1>
              {afterPayment ? (
                <p className={`text-sm ${QUIET}`}>{fromPaid ? w.checkoutPaid : w.checkoutReturn}</p>
              ) : null}
              <p className={LEAD}>{linkOpen ? w.linkOpen : w.body}</p>
              {askForLink(w.fieldLabel, w.submit)}
              {/* A visitor who never paid has no account: the way in is the free first page. A buyer back from checkout would read it as "pay again". */}
              {afterPayment ? null : (
                <Link href={`/#${FIELD_SECTION_ID}`} className={`link link-hover inline-flex min-h-11 items-center self-start text-sm ${QUIET}`}>
                  {w.new}
                </Link>
              )}
            </>
          )}
        </div>
      </main>
    </Surface>
  );
}
